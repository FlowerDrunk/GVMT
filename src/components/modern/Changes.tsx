import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, File, FileCode2, FileImage, FileText, Folder, FolderOpen, List, ListTree, Minus, Plus, Search } from "lucide-react";
import {
  commitRepository,
  getGitIndex,
  getRepositoryStatus,
  setGitStaging,
  type ChangeItem,
  type ChangeStatus,
  type Repository,
} from "../../lib/api";
import { isCommittableChange } from "../../lib/constants";
import { buildChangeTree, type ChangeTreeNode } from "../../lib/utils";
import { useWorkspace } from "../../lib/WorkspaceContext";
import { ChangeBadge } from "../shared/ChangeBadge";
import { ContextMenu, ContextMenuItem } from "../shared/ContextMenu";
import { Modal, ModalHeading } from "../shared/Modal";
import { draftKey, fileKey, fileRows, unavailable, vcs, type FileView, type Snapshot } from "./model";
import { FilePreview } from "./Preview";
import type { Tasks } from "./Tasks";
import { usePreference } from "./usePreference";

function ChangeIcon({ file }: { file: ChangeItem }) {
  const Icon = file.isDir ? Folder
    : /\.(mdx?|txt|rst|pdf|log)$/i.test(file.path) ? FileText
    : /\.(png|jpe?g|svg|webp|gif|bmp|ico)$/i.test(file.path) ? FileImage
    : /\.(tsx?|jsx?|css|scss|html?|vue|json|ya?ml|xml|rs|py|java|cs|c|h|cpp|toml|go)$/i.test(file.path) ? FileCode2
    : File;
  return <Icon aria-hidden="true" className="wb-file-icon" />;
}

type Props = {
  r: Repository;
  snap?: Snapshot;
  view: FileView;
  patch: (next: Partial<FileView>) => void;
  refresh: () => Promise<void>;
  tasks: Tasks;
  divider: ReactNode;
  ignore: (file: ChangeItem) => void;
  quality: () => void;
  resolve: (file: ChangeItem) => void;
};

const labels = ["未暂存", "已暂存", "未跟踪", "待提交"] as const;
const statuses: ChangeStatus[] = [
  "modified",
  "added",
  "deleted",
  "renamed",
  "untracked",
  "conflicted",
  "missing",
  "unknown",
];
function section(f: ChangeItem) {
  return f.vcsType === "svn" ? 3 : f.staged ? 1 : f.status === "untracked" ? 2 : 0;
}

function Composer({
  r,
  snap,
  view,
  files,
  visibleKeys,
  tasks,
  refresh,
  quality,
}: Props & { files: ChangeItem[]; visibleKeys: Set<string> }) {
  const { t } = useWorkspace();
  const { target } = view;
  const git = target === "git";
  const [message, saveDraft] = usePreference(draftKey(r, target));
  const [preview, setPreview] = useState<{ files: ChangeItem[]; tree?: string }>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const chosen = files.filter((f) => isCommittableChange(f) && (git ? f.staged : view.checked.includes(fileKey(f))));
  const hidden = chosen.filter((f) => !visibleKeys.has(fileKey(f))).length;
  const reason =
    unavailable(r, snap, target) ||
    (tasks.busy(r.id)
      ? "该仓库任务进行中"
      : files.some((f) => f.status === "conflicted")
        ? "请先解决冲突"
        : !chosen.length
          ? git
            ? "请先暂存文件"
            : "请先勾选待提交文件"
          : !message.trim()
            ? "请填写提交信息"
            : "");
  const scope = vcs[target] + (git ? " 暂存区" : " 工作副本") + " · " + chosen.length + " 个文件";

  async function inspect() {
    if (reason || reading) return;
    setReading(true);
    setError("");
    try {
      const tree = git ? await getGitIndex(r.id) : undefined;
      if (git && !tree) throw Error("无法读取暂存区");
      setPreview({ files: chosen, tree });
    } catch (e) {
      setError(String(e));
    } finally {
      setReading(false);
    }
  }

  function submit() {
    if (!preview || reason) return;
    const expected = preview.files;
    setPreview(undefined);
    void tasks
      .run(r, "提交 " + vcs[target], async (step) => {
        step("核对文件范围");
        const fresh = await getRepositoryStatus(r.id);
        const actual = fileRows(fresh).filter(
          (f) => f.vcsType === target && (git ? f.staged : view.checked.includes(fileKey(f))),
        );
        const fingerprint = (list: ChangeItem[]) => JSON.stringify(list.map((f) => [fileKey(f), f.status]).sort());
        if (
          fresh.busy ||
          fresh.repositoryId !== r.id ||
          fresh.changes.some((f) => f.vcsType === target && f.status === "conflicted") ||
          fingerprint(actual) !== fingerprint(expected) ||
          (git && (await getGitIndex(r.id)) !== preview.tree)
        ) {
          throw Error("提交范围已变化，请刷新后重新预览");
        }
        step("执行提交与钩子");
        const results = await commitRepository(r.id, {
          message: message.trim(),
          push: false,
          exactScope: true,
          indexTree: preview.tree,
          files: expected.map(({ path, status, vcsType }) => ({ path, status, vcsType })),
        });
        if (!results.length) throw Error("未收到提交结果");
        if (results.some((result) => result.success && result.operation === "commit" && result.vcsType === target)) {
          saveDraft("", true);
        }
        return results;
      })
      .then(async (ok) => {
        if (!ok) setError("提交未全部完成，请展开任务中心查看结果");
        await refresh();
      });
  }

  return (
    <section className="wb-compose">
      <div className="wb-line">
        <strong
          className="wb-ellipsis wb-commit-target"
          title={git ? "提交包含全部已暂存文件。勾选用于批量暂存或取消暂存。" : "只提交已勾选的 SVN 文件"}
        >
          {scope}
        </strong>
        <button
          className={
            "wb-quality-check " +
            (snap?.quality === "未通过" ? "wb-danger" : snap?.quality === "通过" ? "wb-ok" : "wb-link")
          }
          title="最近一次质量检查"
          onClick={quality}
        >
          检查 · {snap?.quality ?? "读取中"}
        </button>
      </div>
      <textarea
        aria-label="提交信息"
        aria-keyshortcuts="Control+Enter Meta+Enter"
        placeholder="说明这次变更的目的…"
        value={message}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void inspect();
          }
        }}
        onChange={(e) => {
          setError("");
          saveDraft(e.target.value);
        }}
      />
      {error && (
        <span className="wb-danger wb-ellipsis" role="alert" title={error}>
          {error}
        </span>
      )}
      <div className="wb-line">
        <small className={"wb-ellipsis" + (hidden && !reason ? " wb-danger" : "")} title={reason || scope}>
          {reason || (hidden ? "含 " + hidden + " 个未显示的文件" : git ? "仅提交，不推送" : "提交至 SVN 服务器")}
        </small>
        <button
          className="wb-btn primary"
          disabled={!!reason || reading}
          title={reason || "预览提交范围 (Ctrl+Enter)"}
          onClick={() => void inspect()}
        >
          预览提交
        </button>
      </div>
      <Modal
        open={!!preview}
        onClose={() => setPreview(undefined)}
        labelledBy="commit-preview"
        className="wb-dialog wb-commit-review"
      >
        <ModalHeading
          title="确认提交范围"
          eyebrow={r.name + " · " + vcs[target] + " · " + (r.branchOrRevision || "")}
          titleId="commit-preview"
          t={t}
          onClose={() => setPreview(undefined)}
        />
        <p className="wb-review-note">
          {git ? "仅提交已暂存的版本，不推送到远端。" : "仅提交以下 SVN 路径至服务器。未跟踪的路径将自动添加。"}
        </p>
        <div className="wb-line">
          <strong>
            {preview?.files.length} 个文件
            {hidden > 0 && <span className="wb-danger"> · 含 {hidden} 个筛选或折叠隐藏的文件</span>}
          </strong>
          <small className={snap?.quality === "未通过" ? "wb-danger" : ""}>质量检查 · {snap?.quality}</small>
        </div>
        <ul className="wb-scope">
          {preview?.files.map((f) => (
            <li key={fileKey(f)}>
              <ChangeBadge status={f.status} t={t} />
              <span>{f.originalPath && f.originalPath + " → "}{f.path}</span>
              {f.worktreeStatus && git && <small>仅暂存版本</small>}
              {f.isDir && !git && <small>仅目录本身，不递归提交内容</small>}
            </li>
          ))}
        </ul>
        <pre>{message}</pre>
        <div className="wb-line">
          <button className="wb-btn" onClick={() => setPreview(undefined)}>
            返回编辑
          </button>
          <button className="wb-btn primary" disabled={!!reason} onClick={submit}>
            确认提交
          </button>
        </div>
      </Modal>
    </section>
  );
}

export function Changes(props: Props) {
  const { r, snap, view, patch, refresh, tasks, divider, ignore, resolve } = props;
  const { t, settings, updateSettings } = useWorkspace();
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<string | undefined>(undefined);
  const git = view.target === "git";
  const tree = settings.defaultViewMode === "tree";
  const [source, setSource] = useState<string>();
  // A search starts expanded without changing the original tree's disclosure state.
  const [searchCollapsed, setSearchCollapsed] = useState<string[]>([]);
  const searching = !!(view.query || view.filter);
  const collapsed = searching ? searchCollapsed : view.collapsed;
  function toggleFolder(folder: string) {
    const next = collapsed.includes(folder) ? collapsed.filter((k) => k !== folder) : [...collapsed, folder];
    if (searching) setSearchCollapsed(next);
    else patch({ collapsed: next });
  }
  const files = fileRows(snap?.status).filter((f) => f.vcsType === view.target);
  const filtered = files.filter(
    (f) => (!view.filter || view.filter === f.status) && f.path.toLowerCase().includes(view.query.toLowerCase()),
  );
  const disabled = tasks.busy(r.id) || !!unavailable(r, snap, view.target);
  const groups = labels.map((label, i) => ({ label, group: filtered.filter((f) => section(f) === i), i }));
  const visible: ChangeItem[] = [];

  function check(items: ChangeItem[], include?: boolean) {
    const keys = new Set(items.filter(isCommittableChange).map(fileKey));
    const add = include ?? items.some((f) => keys.has(fileKey(f)) && !view.checked.includes(fileKey(f)));
    patch({
      checked: add ? [...new Set([...view.checked, ...keys])] : view.checked.filter((k) => !keys.has(k)),
    });
  }
  function selectRange(to: ChangeItem) {
    if (!anchor.current && active) anchor.current = fileKey(active);
    const from = visible.findIndex((f) => fileKey(f) === anchor.current);
    const end = visible.indexOf(to);
    check(from < 0 ? [to] : visible.slice(Math.min(from, end), Math.max(from, end) + 1), true);
  }
  function stage(items: ChangeItem[], staged: boolean) {
    if (disabled || !git || !items.length) return;
    void tasks
      .run(r, (staged ? "暂存" : "取消暂存") + " · " + items.length, () =>
        setGitStaging(
          r.id,
          items.map((f) => f.path),
          staged,
        ),
      )
      .then(() => refresh());
  }
  function focus(file: ChangeItem, keyboard = false) {
    const index = visible.indexOf(file);
    patch({ active: fileKey(file), index });
    if (keyboard) {
      const el = list.current?.querySelectorAll<HTMLButtonElement>(".wb-path")[index];
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "nearest" });
    }
  }
  const groupsWithRows = groups.map(({ label, group, i }) => {
    const byPath = new Map(group.map((f) => [f.path, f]));
    const rows: { file?: ChangeItem; folder?: string; name: string; depth: number }[] = [];
    function visit(nodes: ChangeTreeNode[], depth = 0) {
      for (const node of nodes) {
        if (node.change) {
          const file = byPath.get(node.path);
          if (file) rows.push({ file, name: node.name, depth });
        }
        if (node.children.length) {
          const folder = i + ":" + node.path;
          rows.push({ folder, name: node.name, depth });
          if (!collapsed.includes(folder)) visit(node.children, depth + 1);
        }
      }
    }
    if (tree) visit(buildChangeTree(group));
    else group.forEach((file) => rows.push({ file, name: file.path, depth: 0 }));
    rows.forEach((row) => {
      if (row.file) visible.push(row.file);
    });
    return { rows, label, group, i };
  });
  const active = visible.find((f) => fileKey(f) === view.active) ?? visible[Math.min(view.index, visible.length - 1)];
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = view.scroll;
  }, [r.id, view.target, view.query, view.filter, !!snap?.status]);
  useEffect(() => {
    if (!snap?.status || (!git && (snap.status.warning || snap.status.missingSvnCli))) return;
    const valid = new Set(fileRows(snap.status).map(fileKey));
    const checked = view.checked.filter((k) => valid.has(k));
    const lost = !!view.active && !valid.has(view.active);
    const moved =
      lost &&
      visible.find((f) => fileKey(f) === view.active?.replace(/:(index|work)$/, f.staged ? ":index" : ":work"));
    if (lost || checked.length !== view.checked.length) {
      const next = moved || active;
      patch({ checked, ...(lost ? { active: next && fileKey(next), index: next ? visible.indexOf(next) : 0 } : {}) });
    }
  }, [snap?.status]);

  return (
    <>
      <section className="wb-middle">
        <div className="wb-filter">
          <label className="wb-search">
            <Search />
            <input
              type="search"
              aria-label="搜索变更"
              placeholder="搜索变更"
              value={view.query}
              onChange={(e) => {
                setSearchCollapsed([]);
                patch({ query: e.target.value, scroll: 0 });
              }}
            />
          </label>
          <select
            aria-label="状态过滤"
            value={view.filter}
            onChange={(e) => {
              setSearchCollapsed([]);
              patch({ filter: e.target.value as ChangeStatus, scroll: 0 });
            }}
          >
            <option value="">全部状态</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {t(("change." + status) as Parameters<typeof t>[0])}
              </option>
            ))}
          </select>
          <button
            title={tree ? "平铺" : "树状"}
            aria-label={tree ? "平铺" : "树状"}
            onClick={() => updateSettings({ defaultViewMode: tree ? "flat" : "tree" })}
          >
            {tree ? <List /> : <ListTree />}
          </button>
        </div>
        <div
          className="wb-scroll wb-filelist"
          ref={list}
          onScroll={(e) => patch({ scroll: e.currentTarget.scrollTop })}
          onKeyDown={(e) => {
            if (!active) return;
            const button = (e.target as HTMLElement).closest(".wb-path");
            if (button && e.key === " ") {
              e.preventDefault();
              const row = visible.find((f) => fileKey(f) === button.parentElement?.dataset.file);
              if (row && !e.repeat) {
                anchor.current = fileKey(row);
                check([row]);
                focus(row);
              }
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
              e.preventDefault();
              check(visible, true);
            } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
              e.preventDefault();
              const current = visible.findIndex((f) => fileKey(f) === button?.parentElement?.dataset.file);
              const index = current < 0 ? visible.indexOf(active) : current;
              const next =
                e.key === "Home"
                  ? visible[0]
                  : e.key === "End"
                    ? visible[visible.length - 1]
                    : visible[index + (e.key === "ArrowDown" ? 1 : -1)];
              if (!next) return;
              if (e.shiftKey) selectRange(next);
              else anchor.current = fileKey(next);
              focus(next, true);
            }
          }}
        >
          {groupsWithRows.map(({ rows, label, group, i }) => {
            if (!group.length) return null;
            const eligible = group.filter(isCommittableChange);
            const selected = eligible.filter((f) => view.checked.includes(fileKey(f)));
            const batch = selected.length ? selected : eligible;
            const verb = i === 1 ? "取消暂存" : "暂存";
            return (
              <Fragment key={label}>
                <div className="wb-section">
                  <input
                    type="checkbox"
                    aria-label={"全选" + label}
                    disabled={!eligible.length}
                    checked={!!eligible.length && selected.length === eligible.length}
                    ref={(el) => {
                      if (el) el.indeterminate = selected.length > 0 && selected.length < eligible.length;
                    }}
                    onChange={() => check(eligible)}
                  />
                  <strong>{label}</strong>
                  <small>{group.length}</small>
                  {git && (
                    <button
                      disabled={disabled || !batch.length}
                      title={verb + "本组 " + batch.length + " 个文件"}
                      onClick={() => stage(batch, i !== 1)}
                    >
                      {verb}
                      {selected.length
                        ? "所选 (" + selected.length + ")"
                        : view.query || view.filter
                          ? "筛选结果"
                          : "全部"}
                    </button>
                  )}
                </div>
                {rows.map(({ file: f, folder, name, depth }) => {
                  if (!f && folder)
                    return (
                      <button
                        key={folder}
                        className="wb-folder"
                        style={{ paddingLeft: 12 + depth * 14 }}
                        aria-expanded={!collapsed.includes(folder)}
                        onClick={() => toggleFolder(folder)}
                      >
                        {collapsed.includes(folder) ? (
                          <>
                            <ChevronRight />
                            <Folder />
                          </>
                        ) : (
                          <>
                            <ChevronDown />
                            <FolderOpen />
                          </>
                        )}
                        {name}
                      </button>
                    );
                  if (!f) return null;
                  const allowed = isCommittableChange(f);
                  const key = fileKey(f);
                  const split = tree ? 0 : name.lastIndexOf("/") + 1;
                  return (
                    <ContextMenu
                      key={key}
                      trigger={
                        <div
                          className="wb-file"
                          data-active={active === f}
                          data-file={key}
                          onContextMenu={() => focus(f)}
                        >
                          <input
                            type="checkbox"
                            aria-label={"选择 " + f.path}
                            title={git ? "勾选用于批量" + verb + "，提交范围为整个暂存区" : "勾选以提交该文件"}
                            checked={view.checked.includes(key)}
                            disabled={!allowed}
                            onChange={() => {
                              anchor.current = key;
                              check([f]);
                            }}
                          />
                          <button
                            className="wb-path"
                            style={{ paddingLeft: "min(" + Math.min(depth, 5) * 14 + "px, 14cqw)" }}
                            title={f.originalPath ? f.originalPath + " → " + f.path : f.path}
                            aria-label={f.path}
                            aria-current={active === f}
                            onClick={(e) => {
                              if (e.shiftKey) selectRange(f);
                              else {
                                anchor.current = key;
                                if (e.ctrlKey || e.metaKey) check([f]);
                              }
                              focus(f);
                            }}
                          >
                            <span className="wb-file-label">
                              <ChangeIcon file={f} />
                              <span className="wb-ellipsis">{name.slice(split)}</span>
                              {split > 0 && <small className="wb-ellipsis">{name.slice(0, split - 1)}</small>}
                            </span>
                            <ChangeBadge status={f.status} t={t} />
                          </button>
                          {git && allowed && (
                            <button
                              aria-label={verb + " " + f.path}
                              title={verb}
                              disabled={disabled}
                              onClick={() => stage([f], !f.staged)}
                            >
                              {f.staged ? <Minus /> : <Plus />}
                            </button>
                          )}
                        </div>
                      }
                    >
                      <ContextMenuItem
                        onSelect={() => {
                          setSource(undefined);
                          focus(f);
                        }}
                      >
                        查看 Diff
                      </ContextMenuItem>
                      {git && allowed && !disabled && (
                        <ContextMenuItem onSelect={() => stage([f], !f.staged)}>{verb}</ContextMenuItem>
                      )}
                      {!git && allowed && (
                        <ContextMenuItem onSelect={() => check([f])}>
                          {view.checked.includes(key) ? "取消选择" : "选入提交"}
                        </ContextMenuItem>
                      )}
                      <ContextMenuItem onSelect={() => void navigator.clipboard.writeText(f.path)}>
                        复制路径
                      </ContextMenuItem>
                      {!disabled && f.status === "untracked" && (
                        <ContextMenuItem onSelect={() => ignore(f)}>忽略文件</ContextMenuItem>
                      )}
                      {!git && !disabled && f.status === "conflicted" && (
                        <ContextMenuItem className="danger" onSelect={() => resolve(f)}>
                          标记为已解决…
                        </ContextMenuItem>
                      )}
                    </ContextMenu>
                  );
                })}
              </Fragment>
            );
          })}
          {!filtered.length && (
            <p className="wb-empty">
              {unavailable(r, snap, view.target) || (files.length ? "没有匹配的文件" : "工作区没有变更")}
            </p>
          )}
        </div>
        <Composer {...props} files={files} visibleKeys={new Set(visible.map(fileKey))} />
      </section>
      {divider}
      <FilePreview r={r} file={active} version={snap?.version} source={source} setSource={setSource} />
    </>
  );
}
