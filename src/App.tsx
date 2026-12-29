import { FormEvent, MouseEvent, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { changeKey, getVcsLabels } from "./lib/constants";
import { applyDocumentLanguage, createTranslator } from "./lib/i18n";
import type { Translator } from "./lib/i18n";
import {
  checkRemoteUpdates,
  commitRepository,
  isTauriRuntime,
  retryPush,
  stageAllFiles,
  unstageAllFiles,
  unstageFile,
  type RemoteUpdateStatus,
  updateRepository,
  forceUpdateRepository,
  cloneRepository,
  cancelOperation,
  type ChangeStatus,
  type OperationResult,
  VcsType,
} from "./lib/api";
import {
  buildChangeNodeMap,
  buildChangeTree,
  buildFileEntryMap,
  changeTreeToViewNodes,
  ChangeTreeNode,
  fileBreadcrumbs,
  formatFileSize,
  formatModifiedAt,
  toFileTreeNodes,
} from "./lib/utils";
import { ChangeBadge } from "./components/shared/ChangeBadge";
import { type TreeViewNode } from "./components/shared/TreeView";
import { CommitDialog } from "./components/dialogs/CommitDialog";
import { DeleteConfirmDialog } from "./components/dialogs/DeleteConfirmDialog";
import { IgnoreDialog } from "./components/dialogs/IgnoreDialog";
import { SettingsDialog } from "./components/dialogs/SettingsDialog";
import { useCommit } from "./hooks/useCommit";
import { useContextMenu } from "./hooks/useContextMenu";
import { useVisibleSections, type VisibleSections } from "./hooks/useVisibleSections";
import { useRepositories } from "./hooks/useRepositories";
import { useRepositoryStatus } from "./hooks/useRepositoryStatus";
import { useFileTree } from "./hooks/useFileTree";
import { useChangeTree } from "./hooks/useChangeTree";
import { useIgnoreRules } from "./hooks/useIgnoreRules";
import { useSettings } from "./hooks/useSettings";
import { useOperationHistory } from "./hooks/useOperationHistory";
import { useToast } from "./hooks/useToast";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useUpdateProgress } from "./hooks/useUpdateProgress";
import { CARD_IDS, useCardCollapse, type CardId } from "./hooks/useCardCollapse";
import { ToastContainer } from "./components/workspace/ToastContainer";
import appIcon from "../src-tauri/icons/128x128.png";
import { ActivityRail } from "./components/layout/ActivityRail";
import { CommandBar } from "./components/layout/CommandBar";
import { ExplorerPane } from "./components/panels/ExplorerPane";
import { FileBrowserPanel } from "./components/panels/FileBrowserPanel";
import { RepositorySummaryPanel } from "./components/panels/RepositorySummaryPanel";
import { StatusPanel } from "./components/panels/StatusPanel";
import { ChangesPane } from "./components/panels/ChangesPane";
import { ReviewPane } from "./components/panels/ReviewPane";
import { ThemeDialog } from "./components/panels/ThemePane";
import { UpdateProgressDialog } from "./components/workspace/UpdateProgressDialog";
import { OperationPanel, OperationDetailModal, type DetailSource } from "./components/workspace/OperationPanel";
import { MissionTaskCard } from "./components/workspace/MissionTaskCard";
import { MissionUpdateBanner } from "./components/workspace/MissionUpdateBanner";
import { MissionActivityTimeline } from "./components/workspace/MissionActivityTimeline";
import { ActivityDetailDialog } from "./components/workspace/ActivityDetailDialog";
import { BranchSwitcher } from "./components/workspace/BranchSwitcher";
import { StatusBar, IgnoreContextMenuOverlay } from "./components/workspace/StatusBar";
import { TabPanel } from "./components/shared/TabPanel";
import { CollapsibleCard } from "./components/shared/CollapsibleCard";
import { ErrorBoundary } from "./components/shared/ErrorBoundary";
import { Button } from "./components/ui/button";
import { Modal, ModalHeading } from "./components/shared/Modal";
import { DiffCodeBlock } from "./components/shared/CodeBlock";
import { WorkspaceProvider, useWorkspace } from "./lib/WorkspaceContext";
import { useNativeTitlebar } from "./lib/theme";

const ModernWorkspace = lazy(() => import("./components/modern/ModernWorkspace"));

function AppContent() {
  const { t, settings, updateSettings, toasts, removeToast, setIsLoading, setStatus } = useWorkspace();
  const repo = useRepositories({ setStatus, setIsLoading, t });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isThemeOpen, setIsThemeOpen] = useState(false);
  const Layout = settings.layoutStyle === "modern" ? ModernWorkspace : ClassicWorkspace;

  return (
    <>
      <Suspense fallback={<div role="status">{t("status.starting")}</div>}>
        <Layout repo={repo} onSettings={() => setIsSettingsOpen(true)} onTheme={() => setIsThemeOpen(true)} />
      </Suspense>
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      <SettingsDialog
        open={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        t={t}
        onUpdateSettings={updateSettings}
      />

      <ThemeDialog
        open={isThemeOpen}
        onClose={() => setIsThemeOpen(false)}
        layoutStyle={settings.layoutStyle}
        onLayoutStyleChange={(layoutStyle) => updateSettings({ layoutStyle })}
        t={t}
      />
    </>
  );
}

function ClassicWorkspace({ repo, onSettings, onTheme }: {
  repo: ReturnType<typeof useRepositories>;
  onSettings: () => void;
  onTheme: () => void;
}) {
  const { t, settings, updateSettings, showToast, isLoading, setIsLoading, status, setStatus } = useWorkspace();
  useNativeTitlebar();
  const [hasInitialized, setHasInitialized] = useState(false);
  const [isActivityDialogOpen, setIsActivityDialogOpen] = useState(false);
  const [isBranchSwitcherOpen, setIsBranchSwitcherOpen] = useState(false);
  const [activeSidebarTab, setActiveSidebarTab] = useState<string>("changes");

  const { visibleSections, toggleSection } = useVisibleSections();
  const ignoreContextMenu = useContextMenu<{ path: string; vcsType: VcsType; status?: ChangeStatus }>();

  // Track initial load completion
  useEffect(() => {
    if (!isLoading && !hasInitialized && repo.repositories.length >= 0) {
      setHasInitialized(true);
      if (repo.repositories.length === 0) {
        setStatus(t("status.startupReady"));
      }
    }
  }, [isLoading, hasInitialized, repo.repositories.length]);

  const operationHistory = useOperationHistory(repo.selectedRepository?.id);

  const [failureDetail, setFailureDetail] = useState<DetailSource | null>(null);
  const [failureDetailOpen, setFailureDetailOpen] = useState(false);
  const showOperationFailure = useCallback((results: OperationResult[]) => {
    const failed = results.find((r) => !r.success && r.operation !== "push");
    if (failed) {
      setFailureDetail({ kind: "result", result: failed });
      setFailureDetailOpen(true);
    }
  }, []);

  const statusHook = useRepositoryStatus({
    selectedRepository: repo.selectedRepository,
    autoRefresh: settings.autoRefresh,
    refreshIntervalMs: settings.refreshIntervalMs,
    setStatus,
    setIsLoading,
    t,
    onOperationFailure: showOperationFailure,
    onRepositoryUpdated: repo.refreshLocalRevision,
  });

  const changedFiles = statusHook.repositoryStatus?.changes ?? [];
  const commit = useCommit({ selectedRepository: repo.selectedRepository, changedFiles });

  statusHook.syncKeysRef.current = commit.syncKeys;

  const fileTree = useFileTree({ selectedRepository: repo.selectedRepository, setStatus, t });
  const changeTree = useChangeTree({ selectedRepository: repo.selectedRepository, setStatus, t });
  const updateProgress = useUpdateProgress();
  const [isCloning, setIsCloning] = useState(false);
  const [commitResults, setCommitResults] = useState<OperationResult[] | null>(null);
  const [remoteBehind, setRemoteBehind] = useState<RemoteUpdateStatus | null>(null);
  // 每次渲染同步「当前选中」的 id。落后检测是异步的，结果回来时必须与此刻的选中项比对，
  // 不能与回调闭包里的值比对：发起查询那次渲染的闭包在切仓库后仍是旧 id，比对恒等、防护失效。
  // 写在渲染期而不是 effect 里，是为了让新选中项在本次 commit 前就对防护可见。
  const selectedRepoIdRef = useRef<number | undefined>(undefined);
  selectedRepoIdRef.current = repo.selectedRepository?.id;

  // 落后状态不能只写不清、也不能只清不写：更新后工作副本可能已追平（提示条该消失），
  // 受限深度的更新也可能没真正追平（提示条该留下），只有重查结果能决定。
  // 检测失败静默保留上一次结果，不打断用户正在做的事。
  const refreshRemoteBehind = useCallback(async (repoId: number) => {
    try {
      const next = await checkRemoteUpdates(repoId);
      if (selectedRepoIdRef.current !== repoId) return;
      setRemoteBehind(next.hasUpdates ? next : null);
    } catch {
      /* 静默：检测失败不改变现状 */
    }
  }, []);

  const vcsLabels = useMemo(() => getVcsLabels(t), [t]);
  const handleCommitDialogClose = useCallback(() => {
    commit.setIsCommitDialogOpen(false);
    commit.setCommitError(null);
    setCommitResults(null);
  }, [commit.setIsCommitDialogOpen, commit.setCommitError, setCommitResults]);

  const renderPanelFallback = useCallback((error: Error, reset: () => void) => (
    <section className="flex h-full min-h-[180px] flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm font-semibold text-foreground">{t("error.panelTitle")}</p>
      <p className="text-xs text-muted-foreground">{t("error.panelDescription")}</p>
      <pre className="max-w-full overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-secondary px-3 py-2 text-left text-[11px] text-muted-foreground">{error.message}</pre>
      <Button variant="default" size="sm" onClick={reset}>{t("error.retry")}</Button>
    </section>
  ), [t]);

  // 弹窗关闭时不能继续占据屏幕：CommitDialog 的组件体在 open=false 时仍会执行，
  // 结构性报错不会随关闭消失，兜底必须自己跟随 open 收起。
  const isCommitDialogOpen = commit.isCommitDialogOpen;
  const renderDialogFallback = useCallback((error: Error, reset: () => void) => {
    if (!isCommitDialogOpen) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6" role="alertdialog" aria-modal="true" aria-label={t("error.dialogTitle")}>
        <section className="grid gap-3 rounded-lg border border-border bg-card p-6 text-center shadow-lg w-[min(420px,calc(100vw-3rem))]">
          <p className="text-sm font-semibold text-card-foreground">{t("error.dialogTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("error.dialogDescription")}</p>
          <pre className="max-w-full overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-secondary px-3 py-2 text-left text-[11px] text-muted-foreground">{error.message}</pre>
          <div className="flex justify-center gap-2">
            <Button variant="default" size="sm" onClick={reset}>{t("error.retry")}</Button>
            <Button variant="ghost" size="sm" onClick={handleCommitDialogClose}>{t("ui.close")}</Button>
          </div>
        </section>
      </div>
    );
  }, [t, handleCommitDialogClose, isCommitDialogOpen]);
  const [commitProgressOpen, setCommitProgressOpen] = useState(false);
  const [commitProgressLines, setCommitProgressLines] = useState<string[]>([]);
  const [commitCompleted, setCommitCompleted] = useState(false);
  const [commitDismissed, setCommitDismissed] = useState(false);
  const [cloneDismissed, setCloneDismissed] = useState(false);
  const [cloneLines, setCloneLines] = useState<string[]>([]);
  const [clonePct, setClonePct] = useState<number | null>(null);
  const [cloneStats, setCloneStats] = useState<{ files: number; sizeMb?: number; speedKbps?: number } | null>(null);
  const [expandedProgressRepo, setExpandedProgressRepo] = useState<number | null>(null);

  const [latestSvnRevisions, setLatestSvnRevisions] = useState<Record<number, string>>({});

  const handleOperationResult = useCallback((result: OperationResult) => {
    statusHook.setOperationResults([result]);
    operationHistory.addEntry([result]);
    setStatus(result.summary);
    showOperationFailure([result]);
  }, [statusHook.setOperationResults, operationHistory.addEntry, setStatus, showOperationFailure]);

  const setIgnoreOperationResults = useCallback((results: OperationResult[]) => {
    statusHook.setOperationResults(results);
    showOperationFailure(results);
  }, [statusHook.setOperationResults, showOperationFailure]);

  const handleRemoteUpdate = useCallback(async () => {
    const r = repo.selectedRepository;
    if (!r) return;
    setRemoteBehind(null);
    const repoId = r.id;
    updateProgress.startUpdate(repoId, false);
    let unlisten: (() => void) | null = null;
    if (isTauriRuntime()) {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        const u = await listen<string>("svn-update-line", (e) => {
          updateProgress.addLine(repoId, e.payload);
        });
        unlisten = u;
      } catch { /* ignore */ }
    }
    try {
      const results = await updateRepository(repoId, settings.svnDepth);
      updateProgress.finishUpdate(repoId);
      statusHook.setOperationResults(results);
      operationHistory.addEntry(results);
      showOperationFailure(results);
      await repo.refreshLocalRevision(repoId);
      void statusHook.loadRepositoryStatus(true);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      updateProgress.finishUpdate(repoId);
      setStatus(msg);
    } finally {
      unlisten?.();
      // 更新前先收起提示条只是即时反馈，最终状态由重查决定：
      // 受限深度的更新不一定追平，直接留空会给出「已追平」的假象。
      await refreshRemoteBehind(repoId);
    }
  }, [repo.selectedRepository, settings.svnDepth, updateProgress, statusHook.setOperationResults, operationHistory.addEntry, showOperationFailure, statusHook.loadRepositoryStatus, setStatus, refreshRemoteBehind]);

  const ignore = useIgnoreRules({
    selectedRepository: repo.selectedRepository,
    loadRepositoryStatus: statusHook.loadRepositoryStatus,
    setOperationResults: setIgnoreOperationResults,
    onCloseContextMenu: ignoreContextMenu.close,
    setStatus,
    t,
  });

  const collapse = useCardCollapse();

  useEffect(() => {
    localStorage.removeItem("gvmt-card-order");
  }, []);

  useEffect(() => {
    applyDocumentLanguage(settings.language);
  }, [settings.language]);

  useEffect(() => {
    fileTree.reset();
    changeTree.reset();
    commit.resetCommitState();
    // 必须用 reset()：它同时清 repositoryStatus 与 operationResults。
    // 只清后者会让上一个仓库的变更列表留在界面上，并进入提交框 —— 提交时
    // 会拿新仓库的 id 配上旧仓库的文件路径。
    statusHook.reset();
    repo.setRepositoryPendingDelete(null);
    ignore.reset();
    ignoreContextMenu.close();
    setRemoteBehind(null);

    const r = repo.selectedRepository;
    if (r && r.remoteUrl && r.pathExists) {
      void refreshRemoteBehind(r.id);
    }
  }, [repo.selectedRepository?.id, refreshRemoteBehind]);

  async function handleCommitRepository(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!repo.selectedRepository) {
      setStatus(t("status.selectRepoFirst"));
      return;
    }

    const selectedFiles = commit.committableFiles.filter(
      (change) => commit.selectedCommitKeys.has(changeKey(change)),
    );
    if (selectedFiles.length === 0) {
      setStatus(t("status.selectFilesToCommit"));
      return;
    }
    if (!commit.commitMessageRef.current.trim()) {
      setStatus(t("status.enterCommitMessage"));
      return;
    }

    commit.setIsCommitLoading(true);
    commit.setCommitError(null);
    commit.setCommitHash(null);
    // Close commit dialog immediately, show progress at workspace level
    commit.setIsCommitDialogOpen(false);
    setCommitProgressOpen(true);
    setCommitDismissed(false);
    setCommitCompleted(false);
    setCommitProgressLines([]);
    let unlisten: (() => void) | null = null;
    if (isTauriRuntime()) {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        unlisten = await listen<OperationResult>("commit-step", (e) => {
          const r = e.payload;
          setCommitProgressLines((prev) => [
            ...prev,
            `── ${r.operation} ${r.success ? "✓" : "✗"} ──`,
            ...(r.output ? r.output.split("\n") : ["无输出"]),
          ]);
        });
      } catch { /* ignore */ }
    }
    try {
      const results = await commitRepository(repo.selectedRepository.id, {
        message: commit.commitMessageRef.current,
        push: commit.pushAfterCommit,
        files: selectedFiles,
      });
      statusHook.setOperationResults(results);
      operationHistory.addEntry(results);
      const failed = results.filter((result) => !result.success);
      const commitSuccess = results.some((r) => r.operation === "commit" && r.success);
      const pushFailed = results.some((r) => r.operation === "push" && !r.success);
      const commitOutput = results.find((r) => r.operation === "commit" && r.success)?.output;

      if (commitSuccess) {
        const hashMatch = commitOutput?.match(/\[[\w\/]+\s+([a-f0-9]+)\]/);
        commit.setCommitHash(hashMatch?.[1] ?? null);
      }
      if (failed.length > 0) {
        commit.setCommitError(failed.map((r) => r.warning || r.summary).filter(Boolean).join("\n"));
      }
      setStatus(failed.length === 0 ? t("status.commitComplete") : t("status.commitStepsFailed", { count: failed.length }));
      if (commitSuccess) {
        commit.commitMessageRef.current = "";
        if (pushFailed) showToast(t("status.pushFailedToast"), "error");
        else showToast(t("status.commitSuccessToast"), "success");
      }
      setCommitResults(results);
      showOperationFailure(results);
      setCommitCompleted(true);
      // Auto-close after showing results briefly
      setTimeout(() => {
        setCommitProgressOpen(false);
        setCommitProgressLines([]);
        setCommitCompleted(false);
      }, 2000);
      await repo.refreshLocalRevision(repo.selectedRepository.id);
      await statusHook.loadRepositoryStatus(true);
      void refreshRemoteBehind(repo.selectedRepository.id);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      commit.setCommitError(msg);
      setStatus(msg);
      setCommitProgressOpen(false);
    } finally {
      unlisten?.();
      commit.setIsCommitLoading(false);
    }
  }

  const handleStageAll = useCallback(async () => {
    if (!repo.selectedRepository) return;
    try {
      setIsLoading(true);
      const result = await stageAllFiles(repo.selectedRepository.id);
      statusHook.setOperationResults([result]);
      setStatus(result.summary);
      showOperationFailure([result]);
      await statusHook.loadRepositoryStatus(true);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setIsLoading(false);
    }
  }, [repo.selectedRepository, statusHook.setOperationResults, statusHook.loadRepositoryStatus, setStatus, setIsLoading, showOperationFailure]);

  const handleUnstageAll = useCallback(async () => {
    if (!repo.selectedRepository) return;
    try {
      setIsLoading(true);
      const result = await unstageAllFiles(repo.selectedRepository.id);
      statusHook.setOperationResults([result]);
      setStatus(result.summary);
      showOperationFailure([result]);
      await statusHook.loadRepositoryStatus(true);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setIsLoading(false);
    }
  }, [repo.selectedRepository, statusHook.setOperationResults, statusHook.loadRepositoryStatus, setStatus, setIsLoading, showOperationFailure]);

  const handleUnstageFile = useCallback(async (path: string) => {
    if (!repo.selectedRepository) return;
    try {
      const result = await unstageFile(repo.selectedRepository.id, path);
      statusHook.setOperationResults([result]);
      setStatus(result.summary);
      showOperationFailure([result]);
      await statusHook.loadRepositoryStatus(true);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }, [repo.selectedRepository, statusHook.setOperationResults, statusHook.loadRepositoryStatus, setStatus, showOperationFailure]);

  const handleCommitStaged = useCallback(() => {
    if (!repo.selectedRepository) return;
    commit.setIsCommitDialogOpen(true);
  }, [repo.selectedRepository, commit.setIsCommitDialogOpen]);

  const handleChangeRowContextMenu = useCallback((
    event: MouseEvent<HTMLButtonElement>,
    path: string,
    vcsType: VcsType,
    status?: ChangeStatus,
  ) => {
    event.preventDefault();
    // 文件浏览区右键时只有路径，没有状态；按路径回查变更列表，
    // 让有变更的文件也能用「查看 Diff」，而不是永远显示禁用态。
    const change = changedFiles.find((file) => file.path === path && file.vcsType === vcsType);
    ignoreContextMenu.open(
      { path, vcsType, status: status ?? change?.status },
      event.clientX,
      event.clientY,
    );
  }, [ignoreContextMenu.open, changedFiles]);

  function handleOpenDiffFromContextMenu(path: string, vcsType: VcsType, status?: ChangeStatus) {
    const file = changedFiles.find((f) => f.path === path && f.vcsType === vcsType);
    const resolvedStatus = status ?? file?.status;
    if (!resolvedStatus) {
      setStatus(t("status.noDiffInfo"));
      return;
    }

    void changeTree.handleOpenChangeDiff(path, { status: resolvedStatus, vcsType, staged: file?.staged ?? false });
    ignoreContextMenu.close();
  }

  const currentChangeCount = statusHook.repositoryStatus?.summary.total ?? 0;
  const currentReviewState = statusHook.repositoryStatus
    ? statusHook.repositoryStatus.clean
      ? t("review.reviewStateClean")
      : t("review.reviewStatePending")
    : t("review.reviewStateWaiting");
  const breadcrumbs = fileBreadcrumbs(fileTree.repositoryFiles?.path ?? "");
  const changeTreeData = useMemo(() => buildChangeTree(changedFiles), [changedFiles]);
  const changeTreeWithRoot = useMemo((): ChangeTreeNode[] =>
    repo.selectedRepository && changeTreeData.length > 0
      ? [{ name: repo.selectedRepository.name, path: "", children: changeTreeData }]
      : changeTreeData
  , [changeTreeData, repo.selectedRepository]);
  const fileTreeNodes = useMemo(() => fileTree.repositoryFiles ? toFileTreeNodes(fileTree.repositoryFiles.entries) : [], [fileTree.repositoryFiles]);
  const fileEntryMap = useMemo(() => fileTree.repositoryFiles ? buildFileEntryMap(fileTree.repositoryFiles.entries) : new Map(), [fileTree.repositoryFiles]);
  const changeTreeViewNodes = useMemo(() => changeTreeToViewNodes(changeTreeWithRoot), [changeTreeWithRoot]);
  const changeNodeMap = useMemo(() => buildChangeNodeMap(changeTreeWithRoot), [changeTreeWithRoot]);
  const handleFileTreeToggle = useCallback((path: string) => {
    const entry = fileEntryMap.get(path);
    if (entry) {
      void fileTree.handleExpandFileEntry(entry);
    }
  }, [fileEntryMap, fileTree.handleExpandFileEntry]);
  const handleFileTreeOpen = useCallback((path: string) => {
    const entry = fileEntryMap.get(path);
    if (entry) {
      void fileTree.handleSelectFileEntry(entry);
    }
  }, [fileEntryMap, fileTree.handleSelectFileEntry]);

  const handleOpenChangeDiff = useCallback((path: string, ch: { status: ChangeStatus; vcsType: VcsType; staged: boolean }) => {
    void changeTree.handleOpenChangeDiff(path, ch);
  }, [changeTree.handleOpenChangeDiff]);

  const onStageAllCb = useCallback(() => void handleStageAll(), [handleStageAll]);
  const onUnstageAllCb = useCallback(() => void handleUnstageAll(), [handleUnstageAll]);
  const onCommitStagedCb = useCallback(() => handleCommitStaged(), [handleCommitStaged]);
  const onUnstageFileCb = useCallback((path: string) => void handleUnstageFile(path), [handleUnstageFile]);

  useEffect(() => {
    if (!repo.selectedRepository || !visibleSections.files) return;
    void fileTree.handleLoadRepositoryFiles("");
  }, [repo.selectedRepository?.id, visibleSections.files]);

  const renderFileRow = useCallback((node: TreeViewNode, _level: number, _isExpanded: boolean) => {
    const entry = fileEntryMap.get(node.path);
    const isDirectory = node.isDirectory ?? node.children.length > 0;
    return (
      <>
        {isDirectory ? (
          <svg className="tree-folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
          </svg>
        ) : (
          <svg className="tree-file-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/>
          </svg>
        )}
        <strong>{node.name}</strong>
        <span>{isDirectory ? t("ui.folder") : entry ? formatFileSize(entry.size) : "-"}</span>
        <time>{entry ? formatModifiedAt(entry.modifiedAt) : "-"}</time>
      </>
    );
  }, [fileEntryMap, t]);

  const renderChangeRow = useCallback((node: TreeViewNode, _level: number, _isExpanded: boolean) => {
    const changeNode = changeNodeMap.get(node.path);
    const isDirectory = node.isDirectory ?? node.children.length > 0;
    return (
      <>
        {isDirectory ? (
          <svg className="tree-folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
          </svg>
        ) : (
          <svg className="tree-file-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/>
          </svg>
        )}
        <strong>{node.name}</strong>
        {changeNode?.change || changeNode?.derivedChange ? (
          <>
            <ChangeBadge status={(changeNode.change ?? changeNode.derivedChange)!.status} t={t} isDir={!changeNode.change && !!changeNode.derivedChange} />
          </>
        ) : (
          <span className="tree-dir-count">{node.children.length}</span>
        )}
      </>
    );
  }, [changeNodeMap, t]);

  const shortcuts = useMemo(() => [
    { key: "r", ctrl: true, action: () => statusHook.handleLoadRepositoryStatus(), enabled: !!repo.selectedRepository },
    { key: "F", ctrl: true, shift: true, action: () => toggleSection("files") },
    { key: "D", ctrl: true, shift: true, action: () => {
      if (!visibleSections.review) toggleSection("review");
      setActiveSidebarTab("changes");
    }},
  ], [repo.selectedRepository, visibleSections.review, toggleSection]);
  useKeyboardShortcuts(shortcuts);

  const appShellClassName = `app-shell ${visibleSections.repositories ? "" : "repositories-collapsed"}`;

  // Startup loading screen — shown until first data load completes
  if (!hasInitialized && isLoading) {
    return (
      <div className="startup-loader">
        <div className="startup-loader-content">
          <div className="startup-loader-logo">
            <img src={appIcon} alt="" />
          </div>
          <div className="startup-loader-spinner" />
          <p className="startup-loader-status">{status}</p>
        </div>
      </div>
    );
  }

  const isMission = settings.layoutStyle === "mission";
  const missionChangeCount = statusHook.repositoryStatus?.summary.total ?? changedFiles.length;

  function handleMissionRefresh() {
    void statusHook.loadRepositoryStatus(true);
  }

  function handleMissionOpenCommit() {
    commit.setIsCommitDialogOpen(true);
  }

  function handleMissionOpenReview() {
    if (!visibleSections.review) toggleSection("review");
    setActiveSidebarTab("review");
  }

  function handleMissionUpdate() {
    void handleRemoteUpdate();
  }

  function handleRailToggle(section: keyof VisibleSections) {
    const willOpen = !visibleSections[section];
    toggleSection(section);
    if (isMission && willOpen) {
      if (section === "changes") setActiveSidebarTab("changes");
      else if (section === "review") setActiveSidebarTab("review");
    }
  }

  const updateProgressBar = Object.keys(updateProgress.progressMap).length > 0 ? (
    <div className="workspace-progress-bar">
      {Object.entries(updateProgress.progressMap).map(([repoIdStr, state]) => {
        const repoId = Number(repoIdStr);
        const repoName = repo.repositories.find((r) => r.id === repoId)?.name ?? `#${repoId}`;
        return (
          <button
            key={repoId}
            className={`workspace-progress-chip ${expandedProgressRepo === repoId ? "active" : ""}`}
            type="button"
            onClick={() => setExpandedProgressRepo(expandedProgressRepo === repoId ? null : repoId)}
          >
            <span className="workspace-progress-spinner" />
            <span>{repoName}</span>
            <span className="workspace-progress-count">{state.lines.length}</span>
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <main className={appShellClassName} data-layout={settings.layoutStyle}>
      <ActivityRail
        visibleSections={visibleSections}
        toggleSection={handleRailToggle}
        isLoading={isLoading}
        t={t}
        onOpenSettings={onSettings}
        onOpenThemeSettings={onTheme}
        hideFiles={isMission}
      />

      <div className="sidebar-panels">
        {visibleSections.repositories ? (
          <ExplorerPane
            path={repo.path}
            onPathChange={repo.setPath}
            isLoading={isLoading}
            repositories={repo.repositories}
            selectedRepository={repo.selectedRepository}
            onSelectRepository={repo.setSelectedId}
            onRepositoriesChanged={repo.refreshRepositories}
            onDeleteRepository={(r) => {
              repo.setSelectedId(r.id);
              repo.setRepositoryPendingDelete(r);
            }}
            onRefreshRepositories={repo.refreshRepositories}
            onDropPath={(droppedPath) => {
              repo.setPath(droppedPath);
              showToast(t("status.pathRecognized", { path: droppedPath }), "info");
            }}
            onCollapse={() => toggleSection("repositories")}
            onSetStatus={setStatus}
            isCloningActive={isCloning}
            t={t}
            onCloneRepository={async (url: string, targetPath: string, shallow: boolean, ignoreExternals: boolean) => {
              setIsCloning(true);
              setCloneDismissed(false);
              setCloneLines([]);
              setClonePct(null);
              setCloneStats(null);
              let unlistenLine: (() => void) | null = null;
              let unlistenPct: (() => void) | null = null;
              let unlistenStats: (() => void) | null = null;
              let unlistenReady: (() => void) | null = null;
              if (isTauriRuntime()) {
                try {
                  const { listen } = await import("@tauri-apps/api/event");
                  unlistenLine = await listen<string>("clone-progress-line", (e) => {
                    setCloneLines((prev) => [...prev, e.payload]);
                  });
                  unlistenPct = await listen<number>("clone-progress-pct", (e) => {
                    setClonePct(e.payload);
                  });
                  unlistenStats = await listen<{ files: number; sizeMb?: number; speedKbps?: number }>("clone-progress-stats", (e) => {
                    setCloneStats(e.payload);
                  });
                  // Refresh repo list when .svn is created (before full checkout completes)
                  unlistenReady = await listen<string>("clone-repo-ready", () => {
                    void repo.refreshRepositories();
                  });
                } catch { /* ignore */ }
              }
              try {
                await cloneRepository({ url, path: targetPath, shallow, ignoreExternals });
                showToast(t("status.cloneComplete"), "success");
                setStatus(t("status.cloneComplete"));
                return true;
              } catch (error) {
                const msg = error instanceof Error ? error.message : String(error);
                showToast(msg, "error");
                setStatus(msg);
                return false;
              } finally {
                unlistenLine?.();
                unlistenPct?.();
                unlistenStats?.();
                unlistenReady?.();
                setIsCloning(false);
              }
            }}
            latestSvnRevisions={latestSvnRevisions}
            changeCount={missionChangeCount}
            remoteBehind={Boolean(remoteBehind?.hasUpdates)}
            conflictCount={changedFiles.filter((change) => change.status === "conflicted").length}
          />
        ) : null}
      </div>

      <section className="workspace">
        <CommandBar
          selectedRepository={repo.selectedRepository}
          isLoading={isLoading}
          isIgnoreLoading={ignore.isIgnoreLoading}
          canOpenCommitDialog={commit.canOpenCommitDialog}
          isCommitLoading={commit.isCommitLoading}
          changeCount={missionChangeCount}
          remoteBehind={remoteBehind}
          t={t}
          latestSvnRevisions={latestSvnRevisions}
          onLoadRepositoryStatus={statusHook.handleLoadRepositoryStatus}
          onUpdateRepository={async () => {
            const r = repo.selectedRepository;
            if (!r?.pathExists) return;
            const repoId = r.id;
            updateProgress.startUpdate(repoId, false);
            let unlisten: (() => void) | null = null;
            if (isTauriRuntime()) {
              try {
                const { listen } = await import("@tauri-apps/api/event");
                const u = await listen<string>("svn-update-line", (e) => {
                  updateProgress.addLine(repoId, e.payload);
                });
                unlisten = u;
              } catch { /* ignore */ }
            }
            updateProgress.registerCleanup(repoId, () => unlisten?.());
            try {
              await statusHook.handleUpdateRepository(settings.svnDepth);
            } finally {
              updateProgress.finishUpdate(repoId);
              await refreshRemoteBehind(repoId);
            }
          }}
          onForceUpdateRepository={async () => {
            const r = repo.selectedRepository;
            if (!r?.pathExists) return;
            const repoId = r.id;
            updateProgress.startUpdate(repoId, false);
            let unlisten: (() => void) | null = null;
            if (isTauriRuntime()) {
              try {
                const { listen } = await import("@tauri-apps/api/event");
                const u = await listen<string>("svn-update-line", (e) => {
                  updateProgress.addLine(repoId, e.payload);
                });
                unlisten = u;
              } catch { /* ignore */ }
            }
            updateProgress.registerCleanup(repoId, () => unlisten?.());
            try {
              const result = await forceUpdateRepository(repoId, settings.svnDepth);
              handleOperationResult(result);
              if (result.success) await repo.refreshLocalRevision(repoId);
              await statusHook.loadRepositoryStatus(true);
            } catch (error) {
              // 异常没有 OperationResult，构造一条走统一的失败上报
              const message = error instanceof Error ? error.message : String(error);
              handleOperationResult({
                operation: "update",
                vcsType: r.vcsType,
                success: false,
                summary: message,
                output: message,
                warning: message,
                missingSvnCli: false,
              });
            } finally {
              updateProgress.finishUpdate(repoId);
              await refreshRemoteBehind(repoId);
            }
          }}
          onOpenIgnoreDialog={ignore.handleOpenIgnoreDialog}
          onOpenCommitDialog={() => commit.setIsCommitDialogOpen(true)}
          onSwitchBranch={() => setIsBranchSwitcherOpen(true)}
          onOperationResult={handleOperationResult}
          onStashChanged={() => statusHook.loadRepositoryStatus(true)}
        />

        <div className="workbench">
          <section className={`main-thread${isMission ? " mission-thread" : ""}`}>
            {isMission ? (
              <>
                <div className="mission-thread-scroll">
                  {updateProgressBar}
                  {remoteBehind?.hasUpdates ? (
                    <MissionUpdateBanner
                      details={remoteBehind.details}
                      t={t}
                      onUpdate={handleMissionUpdate}
                    />
                  ) : null}
                  <MissionTaskCard
                    repository={repo.selectedRepository}
                    status={statusHook.repositoryStatus}
                    remoteBehind={remoteBehind}
                    isLoading={isLoading}
                    t={t}
                    onOpenCommit={handleMissionOpenCommit}
                    onOpenReview={handleMissionOpenReview}
                    onUpdate={handleMissionUpdate}
                    onRefresh={handleMissionRefresh}
                  />
                  <MissionActivityTimeline
                    operationResults={statusHook.operationResults}
                    persistedLogs={operationHistory.persistedLogs}
                    t={t}
                    onOpen={() => setIsActivityDialogOpen(true)}
                  />
                </div>
              </>
            ) : (
              <>
            {Object.keys(updateProgress.progressMap).length > 0 ? (
              <div className="workspace-progress-bar">
                {Object.entries(updateProgress.progressMap).map(([repoIdStr, state]) => {
                  const repoId = Number(repoIdStr);
                  const repoName = repo.repositories.find((r) => r.id === repoId)?.name ?? `#${repoId}`;
                  return (
                    <button
                      key={repoId}
                      className={`workspace-progress-chip ${expandedProgressRepo === repoId ? "active" : ""}`}
                      type="button"
                      onClick={() => setExpandedProgressRepo(expandedProgressRepo === repoId ? null : repoId)}
                    >
                      <span className="workspace-progress-spinner" />
                      <span>{repoName}</span>
                      <span className="workspace-progress-count">{state.lines.length}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
            {CARD_IDS.map((cardId) => {
              const content = (() => {
                switch (cardId) {
                  case "repo-summary":
                    return (
                      <RepositorySummaryPanel
                        selectedRepository={repo.selectedRepository}
                        currentReviewState={currentReviewState}
                        currentChangeCount={currentChangeCount}
                        t={t}
                        latestSvnRevision={repo.selectedRepository ? latestSvnRevisions[repo.selectedRepository.id] ?? null : null}
                        onResolveRevision={(repoId, revision) =>
                          setLatestSvnRevisions((prev) => ({ ...prev, [repoId]: revision }))
                        }
                        remoteBehind={remoteBehind}
                        onRemoteUpdate={handleRemoteUpdate}
                      />
                    );
                  case "file-browser":
                    if (!visibleSections.files) return null;
                    return (
                      <FileBrowserPanel
                        repositoryFiles={fileTree.repositoryFiles}
                        selectedRepository={repo.selectedRepository}
                        isFileBrowserLoading={fileTree.isFileBrowserLoading}
                        t={t}
                        onLoadRepositoryFiles={fileTree.handleLoadRepositoryFiles}
                        breadcrumbs={breadcrumbs}
                        fileTreeNodes={fileTreeNodes}
                        expandedFilePaths={fileTree.expandedFilePaths}
                        isFilePreviewOpen={fileTree.isFilePreviewOpen}
                        selectedFilePreview={fileTree.selectedFilePreview}
                        isFilePreviewLoading={fileTree.isFilePreviewLoading}
                        renderFileRow={renderFileRow}
                        onFileTreeToggle={handleFileTreeToggle}
                        onFileTreeOpen={handleFileTreeOpen}
                        onCloseFilePreview={fileTree.closeFilePreview}
                        onContextMenu={handleChangeRowContextMenu}
                      />
                    );
                  case "status":
                    return (
                      <StatusPanel
                        repositoryStatus={statusHook.repositoryStatus}
                        selectedRepository={repo.selectedRepository}
                        t={t}
                        onOpenSvnDownload={statusHook.handleOpenSvnDownload}
                        onSelectChange={changeTree.selectChange}
                        onOpenChangeDiff={(path, ch) => void changeTree.handleOpenChangeDiff(path, ch)}
                        onContextMenu={handleChangeRowContextMenu}
                      />
                    );
                  case "operation":
                    return (
                      <OperationPanel
                        operationResults={statusHook.operationResults}
                        persistedLogs={operationHistory.persistedLogs}
                        t={t}
                        onOpenSvnDownload={statusHook.handleOpenSvnDownload}
                        onClearHistory={operationHistory.clearHistory}
                        onRetryPush={async () => {
                          if (!repo.selectedRepository) return;
                          try {
                            const result = await retryPush(repo.selectedRepository.id);
                            statusHook.setOperationResults([result]);
                            if (result.success) {
                              showToast(t("status.pushRetrySuccess"), "success");
                              setStatus(t("status.pushRetrySuccess"));
                            } else {
                              showToast(t("status.pushRetryFailed"), "error");
                              setStatus(t("status.pushRetryFailed"));
                            }
                          } catch (error) {
                            const msg = error instanceof Error ? error.message : String(error);
                            showToast(msg, "error");
                            setStatus(msg);
                          }
                        }}
                      />
                    );
                  default:
                    return null;
                }
              })();

              if (!content) return null;

              return (
                <CollapsibleCard
                  key={cardId}
                  cardId={cardId}
                  title={cardTitle(cardId, t)}
                  collapsed={collapse.collapsed[cardId] ?? false}
                  onToggle={collapse.toggle}
                >
                  {content}
                </CollapsibleCard>
              );
            })}
              </>
            )}
          </section>

          <TabPanel
            activeTab={activeSidebarTab}
            onActiveTabChange={setActiveSidebarTab}
            defaultWidth={isMission ? 380 : 320}
            tabs={[
              {
                key: "changes",
                label: t("changes.title"),
                visible: visibleSections.changes,
                content: (
                  <ErrorBoundary fallback={renderPanelFallback} resetKeys={[repo.selectedRepository?.id]}>
                    <ChangesPane
                      changedFiles={changedFiles}
                      changeTreeViewNodes={changeTreeViewNodes}
                      expandedChangePaths={changeTree.expandedChangePaths}
                      t={t}
                      renderChangeRow={renderChangeRow}
                      onToggleChangeNode={changeTree.toggleChangeNode}
                      changeNodeMap={changeNodeMap}
                      selectedChange={changeTree.selectedChange}
                      onSelectChange={changeTree.selectChange}
                      onOpenChangeDiff={handleOpenChangeDiff}
                      onContextMenu={handleChangeRowContextMenu}
                      repositoryStatus={statusHook.repositoryStatus}
                      defaultViewMode={settings.defaultViewMode}
                      onViewModeChange={(mode) => updateSettings({ defaultViewMode: mode })}
                      onStageAll={repo.selectedRepository?.vcsType !== "svn" ? onStageAllCb : undefined}
                      onUnstageAll={repo.selectedRepository?.vcsType !== "svn" ? onUnstageAllCb : undefined}
                      onCommitStaged={onCommitStagedCb}
                      onUnstageFile={onUnstageFileCb}
                    />
                  </ErrorBoundary>
                ),
              },
              {
                key: "review",
                label: t("review.reviewQuality"),
                visible: visibleSections.review,
                content: (
                  <ErrorBoundary fallback={renderPanelFallback} resetKeys={[repo.selectedRepository?.id]}>
                    <ReviewPane
                      selectedRepository={repo.selectedRepository}
                      t={t}
                    />
                  </ErrorBoundary>
                ),
              },
            ]}
          />
        </div>

        <StatusBar isLoading={isLoading} status={status} />
      </section>

      <Modal
        open={changeTree.isDiffDialogOpen}
        onClose={changeTree.closeDiffDialog}
        labelledBy="diff-preview-title"
        className="diff-dialog"
      >
        <ModalHeading
          eyebrow={t("diff.view")}
          title={changeTree.selectedChange?.path ?? t("review.reviewStatePending")}
          titleId="diff-preview-title"
          onClose={changeTree.closeDiffDialog}
          t={t}
        />
        <section className="diff-panel diff-dialog-body">
          {changeTree.selectedChange ? (
            <div className="panel-title-row">
              <div className="diff-panel-heading">
                <ChangeBadge status={changeTree.selectedChange.status} t={t} />
                <strong title={changeTree.selectedChange.path}>{changeTree.selectedChange.path}</strong>
                <span className="soft-chip">{getVcsLabels(t)[changeTree.selectedChange.vcsType]}</span>
              </div>
            </div>
          ) : null}
          {changeTree.diffPreview?.warning ? <p className="diff-warning">{changeTree.diffPreview.warning}</p> : null}
          <DiffCodeBlock
            content={
              changeTree.isDiffLoading
                ? t("diff.loading")
                : changeTree.diffPreview?.content || t("diff.empty")
            }
            path={changeTree.selectedChange?.path}
          />
        </section>
      </Modal>

      <IgnoreContextMenuOverlay
        menu={ignoreContextMenu.menu}
        repositoryId={repo.selectedRepository?.id}
        t={t}
        onOpenDiff={handleOpenDiffFromContextMenu}
        onIgnoreFile={(path, vcsType) => ignore.handleAddIgnoreRule(path, vcsType)}
        onClose={ignoreContextMenu.close}
        onOperationResult={(result) => {
          handleOperationResult(result);
          statusHook.loadRepositoryStatus(true);
        }}
      />

      <DeleteConfirmDialog
        repository={repo.repositoryPendingDelete}
        isLoading={isLoading}
        t={t}
        onClose={() => repo.setRepositoryPendingDelete(null)}
        onConfirm={async () => {
          const deletedId = repo.repositoryPendingDelete?.id;
          await repo.handleDeleteRepositoryRecord();
          if (deletedId != null) {
            setLatestSvnRevisions((prev) => {
              if (!(deletedId in prev)) return prev;
              const next = { ...prev };
              delete next[deletedId];
              return next;
            });
          }
        }}
      />

      <IgnoreDialog
        open={ignore.isIgnoreDialogOpen}
        onClose={() => ignore.setIsIgnoreDialogOpen(false)}
        ignoreRules={ignore.ignoreRules}
        isIgnoreLoading={ignore.isIgnoreLoading}
        t={t}
        onSaveGitignore={ignore.handleSaveGitignore}
        onSaveSvnIgnore={ignore.handleSaveSvnIgnore}
        onGitignoreContentChange={(content) =>
          ignore.setIgnoreRules((current) =>
            current ? { ...current, gitignoreContent: content } : current,
          )
        }
        onSvnignoreContentChange={(content) =>
          ignore.setIgnoreRules((current) =>
            current ? { ...current, svnignoreContent: content } : current,
          )
        }
        onRemoveSkipWorktree={(path) => ignore.handleRemoveIgnoreRule(path, "git")}
      />

      <ErrorBoundary fallback={renderDialogFallback} resetKeys={[commit.isCommitDialogOpen]}>
        <CommitDialog
          open={commit.isCommitDialogOpen}
          onClose={handleCommitDialogClose}
          t={t}
          repositoryId={repo.selectedRepository?.id ?? null}
          committableFiles={commit.committableFiles}
          selectedCommitKeys={commit.selectedCommitKeys}
          selectedCommitCount={commit.selectedCommitCount}
          selectedVcsCounts={commit.selectedVcsCounts}
          hasGitCommitSelection={commit.hasGitCommitSelection}
          pushAfterCommit={commit.pushAfterCommit}
          isCommitLoading={commit.isCommitLoading}
          vcsLabels={vcsLabels}
          commitMessageRef={commit.commitMessageRef}
          commitError={commit.commitError}
          commitHash={commit.commitHash}
          commitResults={commitResults}
          onToggleAllFiles={commit.toggleAllCommitFiles}
          onToggleFile={commit.toggleCommitFile}
          onPushToggle={commit.setPushAfterCommit}
          onSubmit={handleCommitRepository}
          onDismissResults={() => setCommitResults(null)}
          onOpenFileDiff={(path, vcsType, status) => {
            const file = changedFiles.find((f) => f.path === path && f.vcsType === vcsType);
            changeTree.handleOpenChangeDiff(path, { status: status as ChangeStatus, vcsType, staged: file?.staged ?? false });
          }}
        />
      </ErrorBoundary>

      <BranchSwitcher
        open={isBranchSwitcherOpen}
        onClose={() => setIsBranchSwitcherOpen(false)}
        repository={repo.selectedRepository}
        t={t}
        onSwitched={(summary) => setStatus(summary)}
      />

      <ActivityDetailDialog
        open={isActivityDialogOpen}
        onClose={() => setIsActivityDialogOpen(false)}
        repository={repo.selectedRepository}
        svnChanges={changedFiles.filter((change) => change.vcsType === "svn")}
        operationResults={statusHook.operationResults}
        persistedLogs={operationHistory.persistedLogs}
        t={t}
        onOpenChangeDiff={(change) => {
          setIsActivityDialogOpen(false);
          void changeTree.handleOpenChangeDiff(change.path, change);
        }}
      />

      <OperationDetailModal
        data={failureDetail}
        open={failureDetailOpen}
        onClose={() => setFailureDetailOpen(false)}
        t={t}
      />

      <UpdateProgressDialog
        open={isCloning && !cloneDismissed}
        onClose={() => setCloneDismissed(true)}
        lines={cloneLines}
        title={t("update.remoteClone")}
        onCancel={() => { cancelOperation(); setIsCloning(false); setCloneDismissed(false); }}
        progress={clonePct}
        stats={cloneStats}
        t={t}
      />

      {isCloning && cloneDismissed ? (
        <button className="floating-progress-indicator" onClick={() => setCloneDismissed(false)} title={t("update.clickToReopen")}>
          <span className="floating-progress-spinner" />
          <span>{t("update.remoteClone")}</span>
        </button>
      ) : null}

      {expandedProgressRepo !== null && updateProgress.progressMap[expandedProgressRepo] ? (
        (() => {
          const state = updateProgress.progressMap[expandedProgressRepo];
          const repoName = repo.repositories.find((r) => r.id === expandedProgressRepo)?.name ?? `#${expandedProgressRepo}`;
          return (
            <UpdateProgressDialog
              open={true}
              onClose={() => setExpandedProgressRepo(null)}
              lines={state.lines}
              title={repoName}
              onCancel={() => { cancelOperation(expandedProgressRepo); updateProgress.finishUpdate(expandedProgressRepo); setExpandedProgressRepo(null); }}
              progress={state.progress}
              stats={state.stats}
              t={t}
              preventBackdropClose={false}
              startedAt={state.startedAt}
            />
          );
        })()
      ) : null}

      <UpdateProgressDialog
        open={commitProgressOpen && !commitDismissed}
        onClose={() => setCommitDismissed(true)}
        lines={commitProgressLines}
        title={t("command.commit")}
        t={t}
        preventBackdropClose={false}
        completed={commitCompleted}
      />

      {commitProgressOpen && commitDismissed ? (
        <button className="floating-progress-indicator" onClick={() => setCommitDismissed(false)} title={t("update.clickToReopen")}>
          <span className="floating-progress-spinner" />
          <span>{t("command.commit")}</span>
        </button>
      ) : null}

    </main>
  );
}

function cardTitle(id: CardId, t: Translator): string {
  switch (id) {
    case "repo-summary": return t("review.repoInfo");
    case "file-browser": return t("browser.title");
    case "status": return t("status.workspaceStatus");
    case "operation": return t("operation.recent");
  }
}

function App() {
  const [status, setStatus] = useState("正在启动...");
  const [isLoading, setIsLoading] = useState(true);

  return (
    <WorkspaceProvider isLoading={isLoading} setIsLoading={setIsLoading} status={status} setStatus={setStatus}>
      <AppContent />
    </WorkspaceProvider>
  );
}

export default App;
