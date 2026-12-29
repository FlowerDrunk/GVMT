import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Brush,
  CloudDownload,
  Ellipsis,
  FileMinus,
  FolderOpen,
  GitBranch,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  forceUpdateRepository,
  getRepositoryRevision,
  gitFetch,
  gitStashDrop,
  gitStashList,
  gitStashPop,
  gitStashPush,
  openInExplorer,
  openInTerminal,
  retryPush,
  svnCleanup,
  switchBranch,
  type GitStashEntry,
  type OperationResult,
  type Repository,
} from "../../lib/api";
import { useWorkspace } from "../../lib/WorkspaceContext";
import { useIgnoreRules } from "../../hooks/useIgnoreRules";
import { IgnoreDialog } from "../dialogs/IgnoreDialog";
import { Modal, ModalHeading } from "../shared/Modal";
import { BranchSwitcher } from "../workspace/BranchSwitcher";
import { unavailable, type Snapshot } from "./model";
import type { Tasks } from "./Tasks";
import "./commands.css";

export type Confirmation = {
  title: string;
  description: string;
  accept: () => void;
  danger?: boolean;
  path?: string;
  acknowledgment?: string;
};

export function Confirm({ value, close }: { value: Confirmation; close: () => void }) {
  const { t } = useWorkspace();
  const [acknowledged, setAcknowledged] = useState(false);
  return (
    <Modal open onClose={close} labelledBy="wb-confirm" className="wb-dialog">
      <ModalHeading
        title={value.title}
        titleId="wb-confirm"
        eyebrow={value.danger ? "高风险操作" : "确认操作"}
        t={t}
        onClose={close}
      />
      {value.path && <code className="wb-confirm-path">{value.path}</code>}
      <p className="wb-confirm-description">{value.description}</p>
      {value.acknowledgment && (
        <label className="wb-confirm-check">
          <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
          {value.acknowledgment}
        </label>
      )}
      <div className="wb-line wb-confirm-actions">
        <button className="wb-btn" onClick={close}>
          取消
        </button>
        <button
          className={"wb-btn " + (value.danger ? "destructive" : "primary")}
          disabled={!!value.acknowledgment && !acknowledged}
          onClick={() => {
            close();
            value.accept();
          }}
        >
          确认{value.title}
        </button>
      </div>
    </Modal>
  );
}

const menuLabels = { more: "更多操作", danger: "高风险操作" };
type Menu = keyof typeof menuLabels;

function moveMenuFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
  if (!options.length) return;
  const current = options.findIndex((button) => button === document.activeElement);
  let next = current + 1;
  if (event.key === "ArrowUp") next = current <= 0 ? options.length - 1 : current - 1;
  if (event.key === "Home") next = 0;
  if (event.key === "End") next = options.length - 1;
  options[next % options.length].focus();
}

export function Commands({
  r,
  snap,
  tasks,
  refresh,
  update,
  confirm,
  setBranch,
}: {
  r: Repository;
  snap?: Snapshot;
  tasks: Tasks;
  refresh: () => Promise<void>;
  update: () => void;
  confirm: (v: Confirmation) => void;
  setBranch: (name: string) => void;
}) {
  const { t, settings, showToast } = useWorkspace();
  const [menu, setMenu] = useState<Menu>();
  const [branches, setBranches] = useState(false);
  const [stashes, setStashes] = useState<GitStashEntry[]>([]);
  const [stashStatus, setStashStatus] = useState("");
  const popup = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const git = r.vcsType === "git" || r.vcsType === "mixed";
  const svn = r.vcsType === "svn" || r.vcsType === "mixed";
  const mixed = r.vcsType === "mixed";
  const busy = tasks.busy(r.id) ? "此仓库有任务进行中" : "";
  const reason = busy || unavailable(r, snap);
  const gitReason = busy || unavailable(r, snap, "git");
  const remote = !r.remoteUrl?.trim() ? "没有配置远端" : "";
  const conflict = snap?.status?.summary.conflicted ? "请先解决冲突" : "";
  const gitChanges = snap?.status?.changes.filter((file) => file.vcsType === "git");
  const gitConflict = gitChanges?.some((file) => file.status === "conflicted") ? "请先解决 Git 冲突" : "";
  const branch = r.branchOrRevision?.trim();
  const detached = git && (!branch || branch === "HEAD") ? "请先切换到本地 Git 分支" : "";
  const updateReason = reason || remote || conflict || detached;
  const pushReason = gitReason || remote || gitConflict || detached;
  const branchReason = mixed ? "混合仓库不支持切换分支" : gitReason || gitConflict;
  const saveReason =
    gitReason ||
    gitConflict ||
    (gitChanges?.some((file) => file.status !== "untracked") ? "" : "没有已跟踪的 Git 变更");
  const popReason = gitReason || gitConflict || stashStatus || (!stashes.length ? "没有可恢复的 Stash" : "");
  const forceReason = mixed ? "混合仓库禁用强制更新，避免删除 Git 文件" : reason || remote;
  const pathReason = !r.pathExists ? "仓库目录不存在" : "";
  const ignore = useIgnoreRules({
    selectedRepository: r,
    t,
    loadRepositoryStatus: refresh,
    onCloseContextMenu: () => {},
    setOperationResults: (results) => {
      void tasks.run(r, "忽略规则", async () => results);
    },
    setStatus: (message) => showToast(r.name + " · " + message.slice(0, 80)),
  });
  function openMenu(name: Menu, button: HTMLButtonElement) {
    trigger.current = button;
    setStashes([]);
    setStashStatus("读取 Stash 中…");
    setMenu(name);
  }
  function closeMenu() {
    setMenu(undefined);
    trigger.current?.focus();
  }
  function menuTrigger(name: Menu) {
    return {
      title: menuLabels[name],
      "aria-label": menuLabels[name],
      "aria-expanded": menu === name,
      "aria-haspopup": "menu" as const,
      onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          openMenu(name, e.currentTarget);
        }
      },
      onClick: (e: MouseEvent<HTMLButtonElement>) => (menu === name ? closeMenu() : openMenu(name, e.currentTarget)),
    };
  }
  useEffect(() => {
    const panel = popup.current;
    if (!menu || !panel) return;
    (panel.querySelector<HTMLButtonElement>("button:enabled") ?? panel).focus();
    const away = (e: PointerEvent) => {
      if (!panel.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) setMenu(undefined);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [menu]);
  useEffect(() => {
    if (!menu || !git || gitReason) return;
    let stopped = false;
    void gitStashList(r.id)
      .then((list) => {
        if (stopped) return;
        setStashes(Array.isArray(list) ? list : []);
        setStashStatus("");
      })
      .catch((error) => {
        if (stopped) return;
        setStashes([]);
        setStashStatus("读取 Stash 失败 · " + String(error));
      });
    return () => {
      stopped = true;
    };
  }, [menu, r.id, git, gitReason]);

  function run(label: string, action: () => Promise<OperationResult | void>, reload = true) {
    setMenu(undefined);
    void tasks.run(r, label, action).then(() => {
      if (reload) void refresh();
    });
  }
  function ask(
    title: string,
    detail: string,
    action: () => Promise<OperationResult>,
    danger = true,
    acknowledgment?: string,
  ) {
    setMenu(undefined);
    confirm({
      title,
      description: r.name + " · " + detail,
      path: r.path,
      danger,
      acknowledgment,
      accept: () => run(title, action),
    });
  }
  function changeStash(entry: GitStashEntry, drop: boolean) {
    const title = drop ? "丢弃 Stash" : "恢复 Stash";
    const detail = drop ? "永久移除" : "应用并移除，可能产生冲突";
    ask(title, detail + " · stash@{" + entry.index + "} " + entry.message, async () => {
      const latest = await gitStashList(r.id);
      if (
        latest.length !== stashes.length ||
        latest.find((item) => item.index === entry.index)?.message !== entry.message
      )
        throw Error("Stash 列表已变化，请重新选择");
      return drop ? gitStashDrop(r.id, entry.index) : gitStashPop(r.id);
    });
  }
  return (
    <div className="wb-actions">
      <button
        className="wb-btn"
        disabled={!!pathReason}
        title={pathReason || "刷新状态 (F5 或 Ctrl+R)"}
        onClick={() => void refresh()}
      >
        <RefreshCw className={snap?.reading ? "wb-spin" : ""} />
        刷新
      </button>
      {git && (
        <button
          className="wb-btn"
          disabled={!!(gitReason || remote)}
          title={gitReason || remote || "Git fetch --prune · 仅获取远端引用"}
          onClick={() => run("获取远端", () => gitFetch(r.id))}
        >
          <CloudDownload />
          获取远端
        </button>
      )}
      <button
        className="wb-btn"
        disabled={!!updateReason}
        title={
          updateReason ||
          (mixed
            ? "先执行 Git pull --ff-only，再执行 SVN update"
            : git
              ? "Git pull --ff-only · 仅快进更新"
              : "SVN update")
        }
        onClick={update}
      >
        <ArrowDown />
        {mixed ? "更新两端" : "更新"}
      </button>
      {git && (
        <button
          className="wb-btn"
          disabled={!!pushReason}
          title={pushReason || "Git push · 推送当前分支"}
          onClick={() =>
            ask(
              "推送",
              "当前 Git 分支为 " + branch + "，将按仓库的 Git 推送配置执行 git push。",
              async () => {
                if ((await getRepositoryRevision(r.id))?.trim() !== branch)
                  throw Error("Git 分支已变化，请刷新后重新确认");
                return retryPush(r.id);
              },
              false,
            )
          }
        >
          <ArrowUp />
          推送{snap?.remote?.ahead ? " " + snap.remote.ahead : ""}
        </button>
      )}
      <button className="wb-btn" {...menuTrigger("more")}>
        <Ellipsis />
      </button>
      {(svn || git) && (
        <button className="wb-btn wb-danger" {...menuTrigger("danger")}>
          <ShieldAlert />
        </button>
      )}
      {menu && (
        <div
          className="wb-menu wb-command-menu"
          ref={popup}
          role="menu"
          tabIndex={-1}
          aria-label={menuLabels[menu]}
          onClick={(event) => {
            if ((event.target as Element).closest("button:enabled")) closeMenu();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.preventDefault();
            if (event.key === "Tab" || event.key === "Escape") closeMenu();
            else moveMenuFocus(event);
          }}
        >
          {menu === "more" ? (
            <>
              {git && (
                <>
                  <small>Git</small>
                  <button
                    role="menuitem"
                    title={branchReason || "选择本地 Git 分支"}
                    disabled={!!branchReason}
                    onClick={() => setBranches(true)}
                  >
                    <GitBranch />
                    切换分支…
                  </button>
                  <button
                    role="menuitem"
                    title={saveReason || "保存 Git 已跟踪文件的变更，未跟踪文件留在工作区"}
                    disabled={!!saveReason}
                    onClick={() => run("保存 Stash", () => gitStashPush(r.id))}
                  >
                    <Archive />
                    保存 Stash
                  </button>
                  <button
                    role="menuitem"
                    disabled={!!popReason}
                    title={popReason || stashes[0]?.message}
                    onClick={() => changeStash(stashes[0], false)}
                  >
                    <ArchiveRestore />
                    恢复最新 Stash ({stashes.length})
                  </button>
                </>
              )}
              {svn && (
                <>
                  <small>SVN</small>
                  <button
                    role="menuitem"
                    title={reason || "SVN cleanup · 清理工作副本锁"}
                    disabled={!!reason}
                    onClick={() => run("清理", () => svnCleanup(r.id))}
                  >
                    <Brush />
                    清理工作副本
                  </button>
                </>
              )}
              <small>工作目录</small>
              <button
                role="menuitem"
                disabled={!!reason}
                title={reason || "编辑忽略规则"}
                onClick={() => void ignore.handleOpenIgnoreDialog()}
              >
                <FileMinus />
                忽略规则…
              </button>
              <button
                role="menuitem"
                disabled={!!pathReason}
                title={pathReason || r.path}
                onClick={() => run("打开终端", () => openInTerminal(r.path), false)}
              >
                <Terminal />
                终端
              </button>
              <button
                role="menuitem"
                disabled={!!pathReason}
                title={pathReason || r.path}
                onClick={() => run("打开目录", () => openInExplorer(r.path), false)}
              >
                <FolderOpen />
                资源管理器
              </button>
            </>
          ) : (
            <>
              <small className="wb-danger">高风险 · 可能丢失本地内容</small>
              {svn && (
                <>
                  <button
                    role="menuitem"
                    disabled={!!forceReason}
                    title={forceReason || "永久删除未版本化和已忽略文件，递归还原后更新"}
                    onClick={() =>
                      ask(
                        "强制更新 SVN",
                        "将永久删除工作副本中的未版本化和已忽略文件，递归还原本地改动，然后执行更新。即使更新失败，也无法撤销清理。",
                        () => forceUpdateRepository(r.id, settings.svnDepth),
                        true,
                        "已备份需要保留的内容，确认丢弃上述文件和改动",
                      )
                    }
                  >
                    <ShieldAlert />
                    强制更新 SVN…
                  </button>
                  <span>{forceReason || "删除未版本化和已忽略文件，还原本地改动"}</span>
                </>
              )}
              {git &&
                stashes.map((s) => (
                  <button
                    key={s.index}
                    role="menuitem"
                    disabled={!!gitReason}
                    title={gitReason || s.message}
                    onClick={() => changeStash(s, true)}
                  >
                    <Trash2 />
                    丢弃 Stash @{s.index} · {s.message}
                  </button>
                ))}
              {git && !stashes.length && (
                <span role="status">{gitReason || stashStatus || "没有可丢弃的 Stash"}</span>
              )}
            </>
          )}
        </div>
      )}
      <BranchSwitcher
        open={branches}
        repository={r}
        onClose={() => setBranches(false)}
        t={t}
        onSwitched={showToast}
        onSelectBranch={(branch) =>
          run("切换分支", async () => {
            const result = await switchBranch(r.id, branch);
            if (result.success) setBranch(branch);
            return result;
          })
        }
      />
      <IgnoreDialog
        open={ignore.isIgnoreDialogOpen}
        onClose={() => ignore.setIsIgnoreDialogOpen(false)}
        ignoreRules={ignore.ignoreRules}
        isIgnoreLoading={ignore.isIgnoreLoading}
        t={t}
        onSaveGitignore={ignore.handleSaveGitignore}
        onSaveSvnIgnore={ignore.handleSaveSvnIgnore}
        onGitignoreContentChange={(gitignoreContent) =>
          ignore.setIgnoreRules((old) => old && { ...old, gitignoreContent })
        }
        onSvnignoreContentChange={(svnignoreContent) =>
          ignore.setIgnoreRules((old) => old && { ...old, svnignoreContent })
        }
        onRemoveSkipWorktree={(path) => ignore.handleRemoveIgnoreRule(path, "git")}
      />
    </div>
  );
}
