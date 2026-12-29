import "./theme.css";
import "./workbench.css";
import "./quality.css";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  CircleAlert,
  FileDiff,
  FolderOpen,
  Folder,
  Layers,
  FolderKanban,
  GitBranch,
  Search,
  RefreshCw,
  Hash,
} from "lucide-react";
import { Sync, EmptyRepository } from "./Surfaces";
import {
  addIgnoreRule,
  cloneRepository,
  openSvnCliDownloadPage,
  svnResolve,
  updateRepository,
  type Repository,
  type QualityScriptResult,
} from "../../lib/api";
import { useWorkspace } from "../../lib/WorkspaceContext";
import { useNativeTitlebar } from "../../lib/theme";
import { useKeyboardShortcuts } from "../../hooks/useKeyboardShortcuts";
import { ExplorerPane } from "../panels/ExplorerPane";
import { QualityScriptsCard } from "../panels/ReviewPane";
import { GitHubPanel } from "../workspace/GitHubPanel";
import { CommitHooks } from "../dialogs/CommitHooks";
import { DeleteConfirmDialog } from "../dialogs/DeleteConfirmDialog";
import { problem, project, repositoryKey, useSnapshots, type Page, type Repositories, type View } from "./model";
import { useNavigation } from "./useNavigation";
import { Overview, ProjectTree, Badge, type Issue } from "./Overview";
import { Changes } from "./Changes";
import { Browser, History } from "./Preview";
import { Commands, Confirm, type Confirmation } from "./Commands";
import { ActivityRail, PaletteDialog, pages, useWidths } from "./Navigation";
import { TaskCenter, useTasks } from "./Tasks";
import icon from "../../../src-tauri/icons/128x128.png";
import "./desktop.css";

export default function ModernWorkspace({
  repo,
  onTheme,
  onSettings,
}: {
  repo: Repositories;
  onTheme: () => void;
  onSettings: () => void;
}) {
  const { t, isLoading, settings, showToast } = useWorkspace();
  useNativeTitlebar();
  const { repositories, selectedRepository: r } = repo;
  const { page, go, view, patch, travel, canBack, canForward } = useNavigation(repo);
  const identity = r ? repositoryKey(r) : "";
  const [prRefresh, setPrRefresh] = useState(0);
  const [palette, setPalette] = useState(false);
  const [confirmation, confirm] = useState<Confirmation>();

  const snapshots = useSnapshots(repositories);
  const tasks = useTasks(repositories);
  const { left, middle, separator } = useWidths();
  const home = page === "home";
  const [selectedProject, chooseProject] = useState("");
  const projectTotals = new Map<string, number>();
  for (const item of repositories) {
    const name = project(item);
    projectTotals.set(name, (projectTotals.get(name) ?? 0) + 1);
  }
  const filterProject = projectTotals.has(selectedProject) ? selectedProject : "";

  const snap = r && snapshots.data[r.id];

  function open(target: Repository, issue?: Issue) {
    if (!issue) return go(home ? "repo" : page, target);
    const changes = snapshots.data[target.id]?.status?.changes;
    const entry = issue === "conflict" ? changes?.find((f) => f.status === "conflicted") : changes?.[0];
    if (issue === "ahead" || issue === "behind" || issue === "error") return go("repo", target, { tab: "sync" });
    go("repo", target, {
      tab: "changes",
      filter: issue === "conflict" ? "conflicted" : "",
      query: "",
      target: entry?.vcsType === "svn" || target.vcsType === "svn" ? "svn" : "git",
    });
  }
  function tab(name: View) {
    go("repo", r, { tab: name });
  }
  function navigate(next: Page) {
    if (next === "repo") tab("changes");
    else go(next);
  }
  async function refresh(target = r) {
    if (!target) return;
    await Promise.all([snapshots.refresh(target), repo.refreshLocalRevision(target.id)]);
  }
  function update(target: Repository) {
    void tasks
      .run(
        target,
        "更新",
        async (step) => {
          step(
            target.vcsType === "svn"
              ? "SVN update"
              : target.vcsType === "git"
                ? "Git pull --ff-only"
                : "Git pull → SVN update",
          );
          return updateRepository(target.id, settings.svnDepth);
        },
        target.vcsType === "svn",
      )
      .then(() => refresh(target));
  }
  async function trackQuality<T extends QualityScriptResult | QualityScriptResult[]>(action: () => Promise<T>) {
    if (!r) throw Error("请选择仓库");
    let value: T | undefined;
    await tasks.run(r, "质量检查", async () => {
      const results = await action();
      value = results;
      return (Array.isArray(results) ? results : [results]).map((result) => ({
        operation: "quality",
        vcsType: r.vcsType,
        success: result.success,
        summary: result.success ? "通过" : "未通过",
        output: result.output,
        warning: null,
        missingSvnCli: false,
      }));
    });
    void snapshots.scan(r);
    if (!value) throw Error("检查未完成，请查看任务中心");
    return value as T;
  }
  function refreshScope() {
    if (page === "pr") setPrRefresh((n) => n + 1);
    if (home) snapshots.refreshAll();
    else void refresh();
  }
  useKeyboardShortcuts([
    ...pages.map(([id], index) => ({ key: String(index + 1), ctrl: true, action: () => navigate(id) })),
    { key: "ArrowLeft", alt: true, action: () => travel(true) },
    { key: "ArrowRight", alt: true, action: () => travel(false) },
    { key: "F5", inEditor: true, action: refreshScope },
    {
      key: "k",
      ctrl: true,
      inEditor: true,
      action: () => {
        if (!document.querySelector('[role="dialog"]')) setPalette(true);
      },
    },
    { key: "r", ctrl: true, inEditor: true, action: refreshScope },
    { key: "f", ctrl: true, shift: true, action: () => tab("files") },
    { key: "d", ctrl: true, shift: true, action: () => tab("changes") },
    {
      key: "Escape",
      action: () => {
        if (!document.querySelector('[role="dialog"],[role="menu"]')) tasks.setExpanded(false);
      },
    },
  ]);
  const ifIdle = (action: (target: Repository) => void) => (target: Repository) => {
    if (tasks.busy(target.id)) {
      showToast(target.name + " 正在执行任务，完成后可修改仓库位置或移除记录", "error");
      return;
    }
    action(target);
  };
  const divider = separator(1);
  const shared = { repos: repositories, data: snapshots.data, open };
  const title = pages.find(([id]) => id === page)?.[1];
  const three = page === "history" || (page === "repo" && view?.tab !== "sync");
  const issue = r && problem(r, snap);
  const scope = r && view && (
    <>
      {(page === "repo" || (page === "history" && r.vcsType === "mixed")) && (
        <div className="wb-sub">
          {page === "repo" &&
            (
              [
                ["changes", "变更", FileDiff],
                ["files", "文件", FolderOpen],
                ["sync", "同步", RefreshCw],
              ] as const
            ).map(([key, label, Icon]) => (
              <button key={key} aria-pressed={key === view.tab} onClick={() => tab(key)}>
                <Icon />
                {label}
                {key === "changes" && <small>{snap?.status?.summary.total ?? "…"}</small>}
              </button>
            ))}
          {r.vcsType === "mixed" && (page === "history" || (page === "repo" && view.tab === "changes")) && (
            <div className="wb-target">
              {(["git", "svn"] as const).map((target) => (
                <button key={target} aria-pressed={view.target === target} onClick={() => go(page, r, { target })}>
                  {target === "git" ? "Git" : "SVN"} ·{" "}
                  {snap?.status?.changes.filter((f) => f.vcsType === target).length ?? "…"}
                </button>
              ))}
            </div>
          )}
          <span className="wb-grow wb-ellipsis" title={r.path}>
            <FolderKanban />
            {project(r)}
          </span>
        </div>
      )}
      {issue && !(page === "repo" && view.tab === "sync") && (
        <div className="wb-warning">
          <CircleAlert />
          <span className="wb-ellipsis" title={issue}>
            {issue}
          </span>
          {snap?.status?.missingSvnCli && (
            <button onClick={() => void openSvnCliDownloadPage("sliksvn")}>安装 SVN CLI</button>
          )}
        </div>
      )}
      <div
        className="wb-panes"
        style={{ gridTemplateColumns: three ? middle + "px 5px minmax(0,1fr)" : "minmax(0,1fr)" }}
      >
        {page === "repo" && view.tab === "changes" && (
          <Changes
            key={identity + view.target}
            r={r}
            snap={snap}
            view={view}
            patch={patch}
            tasks={tasks}
            divider={divider}
            refresh={() => refresh(r)}
            quality={() => go("quality")}
            ignore={(f) => {
              void tasks
                .run(r, "忽略文件", () => addIgnoreRule(r.id, { path: f.path, vcsType: f.vcsType }))
                .then(() => refresh());
            }}
            resolve={(f) =>
              confirm({
                title: "标记为已解决",
                danger: true,
                description: r.name + " · 使用工作副本内容解决 " + f.path,
                accept: () => {
                  void tasks.run(r, "解决冲突", () => svnResolve(r.id, f.path)).then(() => refresh());
                },
              })
            }
          />
        )}
        {page === "repo" && view.tab === "files" && (
          <Browser key={identity} r={r} version={snap?.version} divider={divider} />
        )}
        {page === "history" && (
          <History
            key={identity + view.target}
            target={view.target}
            r={r}
            divider={divider}
            version={snap?.version}
          />
        )}
        {page === "repo" && view.tab === "sync" && <Sync r={r} snap={snap} changes={() => tab("changes")} />}
        {page === "quality" && (
          <div className="wb-scroll wb-page">
            <CommitHooks key={"hooks" + identity} repositoryId={r.id} t={t} />
            <QualityScriptsCard
              key={identity}
              selectedRepository={r}
              t={t}
              trackRun={trackQuality}
              onScriptsChanged={() => void snapshots.scan(r)}
              busy={tasks.busy(r.id)}
            />
          </div>
        )}
        {page === "pr" && (
          <div className="wb-scroll wb-page">
            {r.vcsType === "svn" || !r.remoteUrl ? (
              <EmptyRepository pr />
            ) : (
              <GitHubPanel key={identity} selectedRepository={r} t={t} refreshKey={prRefresh} />
            )}
          </div>
        )}
      </div>
    </>
  );

  return (
    <main className="wb" data-layout="modern" style={{ gridTemplateColumns: left + "px 5px minmax(0,1fr)" }}>
      <ExplorerPane
        path={repo.path}
        onPathChange={repo.setPath}
        isLoading={isLoading}
        repositories={repositories}
        selectedRepository={r}
        onSelectRepository={repo.setSelectedId}
        onRepositoriesChanged={repo.refreshRepositories}
        onDeleteRepository={repo.setRepositoryPendingDelete}
        onRefreshRepositories={repo.refreshRepositories}
        onDropPath={repo.setPath}
        onCollapse={() => go("home")}
        onSetStatus={showToast}
        t={t}
        isCloningActive={tasks.busy(-1)}
        onCloneRepository={(url, path, shallow, ignoreExternals) =>
          tasks.run({ id: -1, name: path, vcsType: "unknown" }, "克隆", async () => {
            await cloneRepository({ url, path, shallow, ignoreExternals });
          })
        }
        renderTree={(baseActions) => {
          const actions = { ...baseActions, edit: ifIdle(baseActions.edit) };
          return (
            <>
              <aside className="wb-sidebar">
                <div className="wb-brand">
                  <img src={icon} alt="" />
                  <strong>HuiStack</strong>
                  <button
                    className="wb-find"
                    title="快速查找 (Ctrl+K)"
                    aria-label="快速查找"
                    onClick={() => setPalette(true)}
                  >
                    <Search />
                    <span>快速查找</span>
                    <kbd>Ctrl K</kbd>
                  </button>
                </div>
                <ActivityRail page={page} go={navigate} onTheme={onTheme} onSettings={onSettings}>
                  <div className="wb-explorer">
                    {home ? (
                      <div className="wb-project-nav wb-scroll">
                        <h2>项目</h2>
                        <button aria-current={!filterProject} onClick={() => chooseProject("")}>
                          <Layers />
                          <span>全部项目</span>
                          <small>{repositories.length}</small>
                        </button>
                        {[...projectTotals]
                          .sort(([a], [b]) => a.localeCompare(b, "zh"))
                          .map(([name, count]) => (
                            <button
                              key={name}
                              title={name}
                              aria-current={filterProject === name}
                              onClick={() => chooseProject(name)}
                            >
                              <Folder />
                              <span className="wb-ellipsis">{name}</span>
                              <small>{count}</small>
                            </button>
                          ))}
                      </div>
                    ) : (
                      <ProjectTree
                        {...shared}
                        actions={actions}
                        current={r?.id}
                        remove={ifIdle(repo.setRepositoryPendingDelete)}
                      />
                    )}
                  </div>
                </ActivityRail>
              </aside>
              {separator(0)}
              <div className="wb-shell">
                <header className="wb-top">
                  <div className="wb-travel">
                    <button title="后退 (Alt+←)" aria-label="后退" disabled={!canBack} onClick={() => travel(true)}>
                      <ArrowLeft />
                    </button>
                    <button
                      title="前进 (Alt+→)"
                      aria-label="前进"
                      disabled={!canForward}
                      onClick={() => travel(false)}
                    >
                      <ArrowRight />
                    </button>
                  </div>
                  <h1>{title}</h1>
                  <ChevronRight className="wb-sep" />
                  {home ? (
                    <strong className="wb-summary">
                      {filterProject || "全部项目"}{" "}
                      <small>{filterProject ? projectTotals.get(filterProject) : repositories.length} 个仓库</small>
                    </strong>
                  ) : r ? (
                    <>
                      <strong className="wb-ellipsis" title={r.path}>
                        {r.name}
                      </strong>
                      <Badge repo={r} />
                      <span className="wb-branch wb-ellipsis" title={r.branchOrRevision ?? ""}>
                        {r.vcsType === "svn" ? <Hash /> : <GitBranch />}
                        {r.branchOrRevision || "—"}
                      </span>
                    </>
                  ) : (
                    <span>请选择仓库</span>
                  )}
                  <div className="wb-grow" />

                  {!home && r && (
                    <Commands
                      key={identity}
                      r={r}
                      snap={snap}
                      tasks={tasks}
                      refresh={refresh}
                      update={() => update(r)}
                      confirm={confirm}
                      setBranch={(name) => repo.setBranch(r.id, name)}
                    />
                  )}
                </header>
                <div className="wb-body">
                  <div style={{ display: home ? "contents" : "none" }}>
                    <Overview
                      filterProject={filterProject}
                      {...shared}
                      actions={actions}
                      update={update}
                      busy={tasks.busy}
                      refresh={refreshScope}
                    />
                  </div>
                  {!home && <div className="wb-area">{scope || <EmptyRepository />}</div>}
                </div>
                <TaskCenter center={tasks} />
              </div>
            </>
          );
        }}
      />
      <DeleteConfirmDialog
        repository={repo.repositoryPendingDelete}
        t={t}
        isLoading={isLoading}
        onClose={() => repo.setRepositoryPendingDelete(null)}
        onConfirm={repo.handleDeleteRepositoryRecord}
      />
      {confirmation && <Confirm value={confirmation} close={() => confirm(undefined)} />}
      {palette && (
        <PaletteDialog
          close={() => setPalette(false)}
          options={[
            ...repositories.map((target) => ({
              label: target.name,
              hint: target.path,
              action: () => go("repo", target),
            })),
            ...pages.map(([id, label], i) => ({ label, hint: "Ctrl + " + (i + 1), action: () => navigate(id) })),
            { label: "刷新", hint: home ? "所有仓库" : r?.name || "", action: refreshScope },
            { label: "文件浏览", hint: "Ctrl Shift F", action: () => tab("files") },
            { label: "显示任务中心", hint: "全局", action: () => tasks.setExpanded(true) },
            { label: "主题与布局", hint: "外观", action: onTheme },
            { label: "设置", hint: "全局", action: onSettings },
          ]}
        />
      )}
    </main>
  );
}
