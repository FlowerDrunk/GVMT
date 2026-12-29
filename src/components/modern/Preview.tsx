import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronDown, ChevronUp, File, FileTerminal, Folder, Maximize2, WrapText } from "lucide-react";
import {
  getRepositoryDiff,
  gitLog,
  listRepositoryFiles,
  readRepositoryFile,
  svnLog,
  type ChangeItem,
  type Repository,
} from "../../lib/api";
import { fetchCommitDetail } from "../../lib/commitDetail";
import { diffLineClassName } from "../../lib/utils";
import { useWorkspace } from "../../lib/WorkspaceContext";
import { CodeBlock, DiffCodeBlock } from "../shared/CodeBlock";
import { Modal, ModalHeading } from "../shared/Modal";
import { fileKey, type Target } from "./model";
import { inlineChanges } from "./inlineChanges";
import { usePreference } from "./usePreference";
import "./files.css";

// Guard both the render before the next effect and late delivery after cleanup.
function useRead<T>(key: string, version: number | undefined, load: () => Promise<T>): { value?: T; error?: string } {
  const [state, set] = useState<{ key: string; value?: T; error?: string }>();
  useEffect(() => {
    if (!key) return;
    let disposed = false;
    void load()
      .then((value) => {
        if (!disposed) set({ key, value });
      })
      .catch((e) => {
        if (!disposed) set({ key, error: String(e) });
      });
    return () => {
      disposed = true;
    };
  }, [key, version]);
  return state?.key === key ? state : {};
}

export function Preview({
  title,
  children,
  controls,
  fileHeader,
}: {
  title: string;
  children: ReactNode;
  controls?: ReactNode;
  fileHeader?: boolean;
}) {
  const { t } = useWorkspace();
  const [full, setFull] = useState(false);
  const split = fileHeader ? Math.max(title.lastIndexOf("/"), title.lastIndexOf("\\")) + 1 : 0;
  return (
    <section className="wb-preview">
      <div className={fileHeader ? "wb-file-preview" : "wb-detail-preview"}>
        <header className="wb-pane-head">
          <strong className="wb-ellipsis wb-preview-title" title={title}>
            {split > 0 && <span className="wb-ellipsis wb-preview-path">{title.slice(0, split)}</span>}
            <span className="wb-ellipsis">{title.slice(split)}</span>
          </strong>
          {controls}
          <button onClick={() => setFull(true)} aria-label="全屏查看" title="全屏查看">
            <Maximize2 />
          </button>
        </header>
        <div className="wb-content">{children}</div>
      </div>
      <Modal open={full} onClose={() => setFull(false)} labelledBy="full-title" className="wb-full">
        <ModalHeading title={title} titleId="full-title" eyebrow="HuiStack" onClose={() => setFull(false)} t={t} />
        <div className="wb-content">{children}</div>
      </Modal>
    </section>
  );
}

// A merge can have a diffstat with no patch. Keep its file names and counts
// aligned without rendering Git's fixed-width padding in a narrow pane.
function DiffStat({ content, wrap }: { content: string; wrap: boolean }) {
  const [heading, ...rows] = content.trimEnd().split(/\r?\n/);
  const totals = /^ (\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?$/.exec(
    rows[rows.length - 1],
  );
  if (totals) rows.pop();
  return (
    <div className="code-block wb-stat" data-wrap={wrap}>
      <div className="wb-stat-heading">
        <code>{heading}</code>
        {totals && (
          <>
            <span>{totals[1]} 个文件</span>
            {totals[2] && <span className="wb-add-count">+{totals[2]}</span>}
            {totals[3] && <span className="wb-del-count">−{totals[3]}</span>}
          </>
        )}
      </div>
      {rows.map((row, index) => {
        const parts = /^ (.+) \| +(.+)$/.exec(row);
        if (!parts)
          return (
            <div key={index} className="wb-stat-total">
              {row.trim()}
            </div>
          );
        const [, path, change] = parts;
        const delta = /^(\d+)\s*(\+*)(-*)$/.exec(change);
        return (
          <div key={index} className="wb-stat-row" title={row.trim()}>
            <span>{path.trimEnd()}</span>
            {delta ? (
              <>
                <span>{delta[1]}</span>
                <span className="wb-stat-delta">
                  <span>{delta[2]}</span>
                  <span>{delta[3]}</span>
                </span>
              </>
            ) : (
              <span>{change.replace(/^Bin (\d+) -> (\d+) bytes$/, "$1 → $2 B")}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

const ReadableCode = memo(function ReadableCode({
  content,
  path,
  caption,
  diff,
  commit,
}: {
  content: string;
  path?: string;
  caption: string;
  diff: boolean;
  commit?: string;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  const [preference, setPreference] = usePreference("gvmt-preview-wrap");
  const wrap = preference !== "off";
  const [original, setOriginal] = useState(false);
  const compact = useMemo(() => {
    if (!diff) return content;
    // git show includes the author, date and message already displayed above the patch.
    if (commit && /^commit [0-9a-f]+/i.test(content)) {
      const patch = content.search(/^diff --/m);
      const body = patch >= 0 ? patch : content.search(/^ [^\n]+ \| +(?:Bin|\d)/m);
      return "commit " + commit + (body < 0 ? "" : "\n" + content.slice(body));
    }
    // Skip only the standard header of a single, unambiguous working-copy diff.
    if (path && content.startsWith("Index: ")) {
      return content.replace(/^Index: [^\n]+\n=+\r?\n--- [^\n]+\n\+\+\+ [^\n]+\n(?=@@)/, "");
    }
    if (path) return content.replace(/^diff --git [^\n]+\nindex [^\n]+\n--- a\/[^\n]+\n\+\+\+ b\/[^\n]+\n(?=@@)/, "");
    return content;
  }, [content, diff, path, commit]);
  const showStats = !original && commit && /^commit [^\n]+\n [^\n]+ \| /.test(compact);
  const Block = diff ? DiffCodeBlock : CodeBlock;
  const counts = useMemo(() => {
    const result = { added: 0, deleted: 0, hunk: 0 };
    if (diff)
      for (const line of content.split("\n")) {
        const kind = diffLineClassName(line);
        if (kind === "added" || kind === "deleted" || kind === "hunk") result[kind]++;
      }
    return result;
  }, [content, diff]);

  function jump(direction: 1 | -1) {
    const pane = toolbar.current?.nextElementSibling;
    if (!pane) return;
    const hunks = Array.from(pane.querySelectorAll(".code-line.hunk"));
    if (!hunks.length) return;
    if (direction < 0) hunks.reverse();
    const top = pane.getBoundingClientRect().top;
    const match = hunks.find((h) => (h.getBoundingClientRect().top - top) * direction > 1);
    (match || hunks[0]).scrollIntoView({ block: "start" });
  }

  return (
    <>
      <div className="wb-caption wb-diff-tools" ref={toolbar}>
        <span className="wb-ellipsis" title={caption}>
          {caption}
        </span>
        {counts.hunk > 0 && (
          <>
            <span className="wb-add-count" title="新增行数">
              +{counts.added}
            </span>
            <span className="wb-del-count" title="删除行数">
              −{counts.deleted}
            </span>
          </>
        )}
        {counts.hunk > 1 && (
          <>
            <button aria-label="上一处差异" title="上一处差异" onClick={() => jump(-1)}>
              <ChevronUp size={15} />
            </button>
            <button aria-label="下一处差异" title="下一处差异" onClick={() => jump(1)}>
              <ChevronDown size={15} />
            </button>
          </>
        )}
        {compact !== content && (
          <button
            aria-pressed={original}
            aria-label={commit ? "原始提交信息" : "完整补丁"}
            title={commit ? "原始提交信息" : "完整补丁"}
            onClick={() => setOriginal(!original)}
          >
            <FileTerminal size={15} />
          </button>
        )}
        <button
          aria-pressed={wrap}
          aria-label="自动换行"
          title="自动换行"
          onClick={() => setPreference(wrap ? "off" : "on")}
        >
          <WrapText size={15} />
        </button>
      </div>
      {showStats ? (
        <DiffStat content={compact} wrap={wrap} />
      ) : (
        <Block
          content={original ? content : compact}
          path={path}
          getEdits={inlineChanges}
          className={(wrap ? "wb-wrapped" : "") + (commit ? " wb-revision" : "")}
        />
      )}
    </>
  );
});

export function FilePreview({
  r,
  file,
  version,
  sourceOnly = false,
  source,
  setSource,
}: {
  r: Repository;
  file?: ChangeItem;
  version?: number;
} & (
  | { sourceOnly: true; source?: never; setSource?: never }
  | { sourceOnly?: false; source?: string; setSource: (next?: string) => void }
)) {
  const raw = sourceOnly || (!!file && source === fileKey(file) && file.status !== "deleted");
  const key = file && !file.isDir ? [r.id, fileKey(file), file.status, raw].join("|") : "";
  const { value, error } = useRead(key, version, async () => {
    const result = raw
      ? await readRepositoryFile(r.id, file!.path)
      : await getRepositoryDiff(r.id, {
          path: file!.path,
          vcsType: file!.vcsType,
          status: file!.status,
          staged: !!file!.staged,
        });
    if (result.repositoryId !== r.id || result.path.replace(/\\/g, "/") !== file!.path.replace(/\\/g, "/")) {
      throw Error("预览内容与当前文件不匹配");
    }
    return result;
  });
  const caption = raw
    ? "工作区文件"
    : file?.staged
      ? "暂存区 · HEAD → Index"
      : file?.vcsType === "svn"
        ? "SVN · 工作副本"
        : file?.status === "untracked"
          ? "工作区 · 未跟踪"
          : "工作区 · 未暂存";
  return (
    <Preview
      title={file?.path || "文件预览"}
      fileHeader={!value?.warning}
      controls={
        file &&
        setSource && (
          <div className="wb-file-switch">
            <button aria-pressed={!raw} onClick={() => setSource(undefined)}>
              Diff
            </button>
            <button
              aria-pressed={raw}
              disabled={file.status === "deleted"}
              title="工作区文件"
              onClick={() => setSource(fileKey(file))}
            >
              文件
            </button>
          </div>
        )
      }
    >
      {!file || file.isDir || error || !value || value.isBinary || !value.content ? (
        <p className="wb-empty">
          {!file
            ? "选择文件查看内容"
            : file.isDir
              ? "目录没有文件预览"
              : error || (!value ? "读取中…" : value.warning || (value.isBinary ? "二进制文件" : "没有文本差异"))}
        </p>
      ) : (
        <ReadableCode
          key={key}
          diff={!raw && file.status !== "untracked"}
          caption={[caption, value.warning].filter(Boolean).join(" · ")}
          content={value.content}
          path={file.path}
        />
      )}
    </Preview>
  );
}

export function Browser({ r, divider, version }: { r: Repository; divider: ReactNode; version?: number }) {
  const [dir, setDir] = useState("");
  const [path, setPath] = useState("");
  const { value, error } = useRead(r.id + ":" + dir, version, () => listRepositoryFiles(r.id, dir));
  return (
    <>
      <section className="wb-middle">
        <header className="wb-pane-head">
          <button aria-label="上级目录" disabled={!dir} onClick={() => setDir(value?.parentPath || "")}>
            <ArrowLeft />
          </button>
          <strong className="wb-ellipsis">{dir || "仓库根目录"}</strong>
        </header>
        <div className="wb-scroll">
          {error ||
            value?.entries.map((entry) => {
              const folder = entry.entryType === "directory";
              return (
                <button
                  className="wb-folder"
                  key={entry.path}
                  aria-current={entry.path === path}
                  onClick={() => (folder ? setDir(entry.path) : setPath(entry.path))}
                >
                  {folder ? <Folder /> : <File />}
                  <span className="wb-ellipsis">{entry.name}</span>
                </button>
              );
            })}
        </div>
      </section>
      {divider}
      <FilePreview
        r={r}
        version={version}
        sourceOnly
        file={path ? { path, vcsType: r.vcsType, staged: false, status: "unknown" } : undefined}
      />
    </>
  );
}

export function History({
  r,
  target,
  divider,
  version,
}: {
  r: Repository;
  target: Target;
  divider: ReactNode;
  version?: number;
}) {
  const [selected, select] = useState("");
  const logs = useRead(r.id + target, version, async () =>
    target === "git"
      ? (await gitLog(r.id, 100)).map((item) => ({ ...item, label: item.hash }))
      : (await svnLog(r.id, 100)).map((item) => ({ ...item, label: "r" + item.revision })),
  );
  const entry = logs.value?.find((e) => e.label === selected) ?? logs.value?.[0];
  const detail = useRead(entry ? r.id + ":" + entry.label : "", undefined, () => fetchCommitDetail(r, entry!.label));
  return (
    <>
      <section className="wb-middle">
        <div className="wb-pane-head">
          <strong>提交历史</strong>
          <small>{logs.value?.length}</small>
        </div>
        <div className="wb-scroll">
          {logs.error ||
            logs.value?.map((e) => (
              <button
                key={e.label}
                className="wb-history"
                aria-current={entry === e}
                title={e.message}
                onClick={() => select(e.label)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  const row = event.currentTarget;
                  const next = event.key === "ArrowUp" ? row.previousElementSibling : row.nextElementSibling;
                  if (next instanceof HTMLButtonElement) {
                    next.focus();
                    next.click();
                  }
                }}
              >
                <span className="wb-ellipsis">{e.message}</span>
                <small className="wb-history-meta">
                  <code>{e.label}</code>
                  <span className="wb-ellipsis">{e.author}</span>
                  <time>{e.date.slice(0, 10)}</time>
                </small>
              </button>
            ))}
          {!logs.value?.length && !logs.error && <p className="wb-empty">{logs.value ? "暂无提交" : "读取中…"}</p>}
        </div>
      </section>
      {divider}
      <Preview title={entry?.message || "提交详情"}>
        {detail.error ||
          (detail.value && entry && (
            <ReadableCode
              key={entry.label}
              diff
              commit={target === "git" ? entry.label : undefined}
              caption={(target === "svn" ? entry.label + " · " : "") + entry.author + " · " + entry.date}
              content={detail.value.diff || "没有可展示的差异"}
            />
          ))}
      </Preview>
    </>
  );
}
