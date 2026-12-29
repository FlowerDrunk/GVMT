import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  CircleCheck,
  Cloud,
  FileDiff,
  GitBranch,
  HardDrive,
  GitPullRequest,
  FolderGit2,
  CircleHelp,
} from "lucide-react";
import { openSvnCliDownloadPage, type Repository } from "../../lib/api";
import { problem, type Snapshot } from "./model";

export function Sync({ r, snap, changes }: { r: Repository; snap?: Snapshot; changes: () => void }) {
  const git = r.vcsType !== "svn";
  const remote = snap?.remote;
  const issue = problem(r, snap);
  const pending = snap?.checkingRemote;
  const behind = remote?.hasUpdates;
  const ahead = remote?.ahead;
  const incoming = pending
    ? "检测中…"
    : !remote
      ? "状态未知"
      : !behind
        ? "已是最新"
        : remote.behind
          ? remote.behind + " 个提交"
          : remote.details || "有更新";
  const branch = r.branchOrRevision;
  return (
    <section className="wb-sync">
      <header>
        <HardDrive />
        <strong>{r.name}</strong>
        {branch && (
          <span className="wb-branch">
            <GitBranch />
            {branch}
          </span>
        )}
      </header>
      <div className="wb-upstream">
        <Cloud />
        <span className="wb-ellipsis" title={r.remoteUrl || undefined}>
          {r.remoteUrl || "未配置远端"}
        </span>
      </div>
      {issue && (
        <p className="wb-warning wb-sync-notice" role="status">
          <CircleAlert />
          {issue}
          {snap?.status?.missingSvnCli && (
            <button onClick={() => void openSvnCliDownloadPage("sliksvn")}>安装 SVN CLI</button>
          )}
        </p>
      )}
      <dl>
        <div>
          <dt>
            <ArrowDown />
            待更新
          </dt>
          <dd className={behind ? "wb-accent" : ""}>
            {!pending && remote && !behind && <CircleCheck className="wb-ok" />}
            {incoming}
          </dd>
        </div>
        {git && (
          <div>
            <dt>
              <ArrowUp />
              待推送
            </dt>
            <dd className={ahead ? "wb-accent" : ""}>
              {ahead == null ? "未取得上游跟踪信息" : ahead ? ahead + " 个提交" : "无待推送提交"}
            </dd>
          </div>
        )}
        <div>
          <dt>
            <FileDiff />
            本地变更
          </dt>
          <dd>
            <button className="wb-link" onClick={changes}>
              {snap?.status?.summary.total ?? "—"} 个文件 · 查看本地变更
            </button>
          </dd>
        </div>
      </dl>
      {git && (
        <p className="wb-info">
          <CircleHelp />
          提交数来自本地跟踪分支。选择上方的“获取远端”可刷新计数。
        </p>
      )}
    </section>
  );
}

export function EmptyRepository({ pr = false }: { pr?: boolean }) {
  const Icon = pr ? GitPullRequest : FolderGit2;
  return (
    <div className="wb-placeholder">
      <Icon />
      <strong>{pr ? "尚未连接 GitHub" : "选择一个仓库"}</strong>
      <p>{pr ? "PR/CI 需要配置 GitHub 远端的 Git 仓库" : "使用左侧的 + 添加本地仓库或克隆远端仓库。"}</p>
    </div>
  );
}
