import { useCallback, useEffect, useRef, useState } from "react";
import type { CommitDetail, GitCommitLog, GitStashEntry, OperationResult, RemoteUpdateStatus, Repository } from "../../lib/api";
import { gitFetch, gitLog, gitShowDetail, gitStashDrop, gitStashList, gitStashPop, gitStashPush, openInExplorer, openInTerminal, svnCleanup, svnLog, svnShowDetail } from "../../lib/api";
import { getVcsLabels } from "../../lib/constants";
import type { Translator } from "../../lib/i18n";
import { Modal, ModalHeading } from "../shared/Modal";
import { CommitDiffSection } from "../shared/CommitDiffSection";
import { ForceUpdateConfirmDialog } from "../dialogs/ForceUpdateConfirmDialog";

interface CommandBarProps {
  selectedRepository: Repository | undefined;
  isLoading: boolean;
  isIgnoreLoading: boolean;
  canOpenCommitDialog: boolean;
  isCommitLoading: boolean;
  changeCount?: number;
  remoteBehind?: RemoteUpdateStatus | null;
  t: Translator;
  latestSvnRevisions?: Record<number, string>;
  onLoadRepositoryStatus: () => void;
  onUpdateRepository: () => void;
  onForceUpdateRepository: () => void;
  onOpenIgnoreDialog: () => void;
  onOpenCommitDialog: () => void;
  onSwitchBranch: () => void;
  onOperationResult: (result: OperationResult) => void;
  onStashChanged: () => void;
}

// ── SVG 图标 ──

function RefreshIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/></svg>; }
function CommitIcon() { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/></svg>; }
function IgnoreIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="4.9" y1="4.9" x2="19.1" y2="19.1"/></svg>; }
function FetchIcon() { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>; }
function StashIcon() { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 2v20M4 12l8 8 8-8"/></svg>; }
function LogIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>; }
function UpdateIcon() { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.5 15a9 9 0 1 1-2.3-9.8"/></svg>; }
function CleanIcon() { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>; }
function FolderIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>; }
function TerminalIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><polyline points="7 9 10 12 7 15"/><line x1="13" y1="15" x2="17" y2="15"/></svg>; }
function ChevronDown() { return <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>; }

export function CommandBar({
  selectedRepository,
  isLoading,
  isIgnoreLoading,
  canOpenCommitDialog,
  isCommitLoading,
  changeCount = 0,
  remoteBehind = null,
  t,
  latestSvnRevisions = {},
  onLoadRepositoryStatus,
  onUpdateRepository,
  onForceUpdateRepository,
  onOpenIgnoreDialog,
  onOpenCommitDialog,
  onSwitchBranch,
  onOperationResult,
  onStashChanged,
}: CommandBarProps) {
  const [isLogOpen, setIsLogOpen] = useState(false);
  const [logs, setLogs] = useState<GitCommitLog[]>([]);
  const [isLogLoading, setIsLogLoading] = useState(false);
  const [isStashMenuOpen, setIsStashMenuOpen] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [stashEntries, setStashEntries] = useState<GitStashEntry[]>([]);
  const stashMenuRef = useRef<HTMLDivElement>(null);
  const logMenuRef = useRef<HTMLDivElement>(null);
  const isGitRepo = selectedRepository?.vcsType === "git" || selectedRepository?.vcsType === "mixed";
  const isSvnRepo = selectedRepository?.vcsType === "svn" || selectedRepository?.vcsType === "mixed";
  const repoUsable = selectedRepository ? selectedRepository.pathExists : false;
  const [isCleaningUp, setIsCleaningUp] = useState(false);
  const [isOpeningTerminal, setIsOpeningTerminal] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  // ── Log detail & context menu state ──
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, CommitDetail>>({});
  const [detailLoading, setDetailLoading] = useState<string | null>(null);
  const [logMenu, setLogMenu] = useState<{ x: number; y: number; entry: GitCommitLog } | null>(null);
  const repoId = selectedRepository?.id;

  const closeLogMenu = useCallback(() => setLogMenu(null), []);

  // 切换仓库时清理上一个仓库遗留的日志/详情/stash 状态，避免 detailCache 无限累积
  useEffect(() => {
    setLogs([]);
    setStashEntries([]);
    setExpandedIdx(null);
    setDetailCache({});
    setLogMenu(null);
    setIsLogOpen(false);
  }, [repoId]);

  useEffect(() => {
    if (!logMenu) return;
    function onClick(e: MouseEvent) {
      if (logMenuRef.current && !logMenuRef.current.contains(e.target as Node)) closeLogMenu();
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [logMenu, closeLogMenu]);

  async function loadDetail(idx: number, entry: GitCommitLog) {
    if (!repoId) return;
    const cacheKey = entry.hash;
    if (detailCache[cacheKey]) return;
    setDetailLoading(cacheKey);
    try {
      const isSvn = entry.hash.startsWith("r");
      const detail = isSvn
        ? await svnShowDetail(repoId, parseInt(entry.hash.slice(1), 10))
        : await gitShowDetail(repoId, entry.hash);
      setDetailCache((prev) => ({ ...prev, [cacheKey]: detail }));
    } catch {
      // silently ignore load failures
    } finally {
      setDetailLoading(null);
    }
  }

  function handleLogItemClick(idx: number) {
    const entry = logs[idx];
    if (!entry) return;
    if (expandedIdx === idx) {
      setExpandedIdx(null);
      return;
    }
    setExpandedIdx(idx);
    loadDetail(idx, entry);
  }

  function handleLogContextMenu(e: React.MouseEvent, idx: number) {
    e.preventDefault();
    const entry = logs[idx];
    if (!entry) return;
    setLogMenu({ x: e.clientX, y: e.clientY, entry });
  }

  function handleCopyHash() {
    if (logMenu) {
      navigator.clipboard.writeText(logMenu.entry.hash).catch(() => {});
    }
    closeLogMenu();
  }

  async function handleGitFetch() {
    if (!selectedRepository) return;
    setIsFetching(true);
    try {
      onOperationResult(await gitFetch(selectedRepository.id));
    } catch (error) {
      // 异常没有 OperationResult，构造一条走统一的失败上报
      const message = error instanceof Error ? error.message : String(error);
      onOperationResult({ operation: "fetch", vcsType: selectedRepository.vcsType, success: false, summary: message, output: message, warning: message, missingSvnCli: false });
    } finally {
      setIsFetching(false);
    }
  }

  async function handleStashPush() {
    if (!selectedRepository) return;
    try {
      onOperationResult(await gitStashPush(selectedRepository.id));
      onStashChanged(); setIsStashMenuOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onOperationResult({ operation: "stash", vcsType: selectedRepository.vcsType, success: false, summary: message, output: message, warning: message, missingSvnCli: false });
    }
  }

  async function handleStashPop() {
    if (!selectedRepository) return;
    try {
      onOperationResult(await gitStashPop(selectedRepository.id));
      onStashChanged(); setIsStashMenuOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onOperationResult({ operation: "stash", vcsType: selectedRepository.vcsType, success: false, summary: message, output: message, warning: message, missingSvnCli: false });
    }
  }

  async function handleStashDrop(index: number) {
    if (!selectedRepository) return;
    try {
      onOperationResult(await gitStashDrop(selectedRepository.id, index));
      onStashChanged();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onOperationResult({ operation: "stash", vcsType: selectedRepository.vcsType, success: false, summary: message, output: message, warning: message, missingSvnCli: false });
    }
  }

  async function handleOpenGitLog() {
    if (!selectedRepository) return;
    setIsLogOpen(true); setIsLogLoading(true);
    try {
      setLogs(await gitLog(selectedRepository.id, 20));
    } catch (error) {
      // 异常没有 OperationResult，构造一条走统一的失败上报
      const message = error instanceof Error ? error.message : String(error);
      onOperationResult({ operation: "log", vcsType: selectedRepository.vcsType, success: false, summary: message, output: message, warning: message, missingSvnCli: false });
    } finally {
      setIsLogLoading(false);
    }
  }

  async function handleSvnCleanup() {
    if (!selectedRepository) return;
    setIsCleaningUp(true);
    try {
      onOperationResult(await svnCleanup(selectedRepository.id));
    } catch (error) {
      // 异常没有 OperationResult，构造一条走统一的失败上报
      const message = error instanceof Error ? error.message : String(error);
      onOperationResult({ operation: "cleanup", vcsType: selectedRepository.vcsType, success: false, summary: message, output: message, warning: message, missingSvnCli: false });
    } finally {
      setIsCleaningUp(false);
    }
  }

  async function handleOpenExplorer() {
    if (!selectedRepository?.path) return;
    try { await openInExplorer(selectedRepository.path); } catch { /* ignore */ }
  }

  async function handleOpenTerminal() {
    if (!selectedRepository?.path || !repoUsable || isOpeningTerminal) return;
    setIsOpeningTerminal(true);
    try {
      await openInTerminal(selectedRepository.path);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onOperationResult({ operation: "open-terminal", vcsType: selectedRepository.vcsType, success: false, summary: t("command.openTerminalFailed"), output: message, warning: message, missingSvnCli: false });
    } finally {
      setIsOpeningTerminal(false);
    }
  }

  async function handleOpenSvnLog() {
    if (!selectedRepository) return;
    setIsLogOpen(true); setIsLogLoading(true);
    try {
      const entries = await svnLog(selectedRepository.id, 20);
      setLogs(entries.map((e) => ({ hash: `r${e.revision}`, author: e.author, date: e.date, message: e.message })));
    } catch (error) {
      // 异常没有 OperationResult，构造一条走统一的失败上报
      const message = error instanceof Error ? error.message : String(error);
      onOperationResult({ operation: "log", vcsType: selectedRepository.vcsType, success: false, summary: message, output: message, warning: message, missingSvnCli: false });
    } finally {
      setIsLogLoading(false);
    }
  }

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (stashMenuRef.current && !stashMenuRef.current.contains(event.target as Node)) setIsStashMenuOpen(false);
    }
    if (isStashMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      gitStashList(selectedRepository!.id).then(setStashEntries).catch((error) => {
        // 异常没有 OperationResult，构造一条走统一的失败上报
        const message = error instanceof Error ? error.message : String(error);
        onOperationResult({ operation: "stash", vcsType: selectedRepository!.vcsType, success: false, summary: message, output: message, warning: message, missingSvnCli: false });
      });
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isStashMenuOpen, selectedRepository?.id]);

  return (
    <header className="command-bar">
      <div className="cmd-float-block command-info-block">
        <div className="command-info">
          <div className="command-info-row">
            <span className={`repo-dot ${selectedRepository ? (selectedRepository.vcsType === "unknown" ? "warning" : "ready") : "warning"}`} />
            <strong className="command-repo-name">{selectedRepository?.name ?? t("command.selectRepository")}</strong>
            {selectedRepository ? (
              <>
                <span className="command-info-divider" aria-hidden="true" />
                <span className={`cmd-vcs-tag ${selectedRepository.vcsType}`}>{getVcsLabels(t)[selectedRepository.vcsType]}</span>
                {(() => {
                  const rev = latestSvnRevisions[selectedRepository.id] ?? selectedRepository.branchOrRevision;
                  return rev ? (
                    <button className="cmd-rev-btn" type="button" onClick={onSwitchBranch}>{rev}</button>
                  ) : null;
                })()}
                <span className={`command-info-change ${changeCount > 0 ? "dirty" : "clean"}`}>
                  {changeCount > 0 ? t("mission.changesCount", { count: changeCount }) : t("mission.clean")}
                </span>
                {remoteBehind?.hasUpdates ? (
                  <span className="cmd-sync-chip warn">
                    <span className="cmd-sync-dot" />
                    {t("mission.statusUpdatable")}
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className="cmd-float-block command-primary-block command-button-block">
        <div className="cmd-group">
          <button className="cmd-btn cmd-icon-only" type="button" disabled={!selectedRepository || !repoUsable || isLoading} onClick={onLoadRepositoryStatus} aria-label={t("command.refreshStatus")} title={t("command.refreshStatus")}>
            <RefreshIcon />
          </button>
          {isGitRepo ? (
            <button className="cmd-btn cmd-icon-only" type="button" disabled={!selectedRepository || !repoUsable} onClick={handleOpenGitLog} aria-label={t("command.log")} title={t("command.log")}>
              <LogIcon />
            </button>
          ) : isSvnRepo ? (
            <button className="cmd-btn cmd-icon-only" type="button" disabled={!selectedRepository || !repoUsable} onClick={handleOpenSvnLog} aria-label={t("command.log")} title={t("command.log")}>
              <LogIcon />
            </button>
          ) : null}
          <button className="cmd-btn cmd-icon-only" type="button" disabled={!selectedRepository || !repoUsable || isIgnoreLoading} onClick={onOpenIgnoreDialog} aria-label={t("command.ignore")} title={t("command.ignore")}>
            <IgnoreIcon />
          </button>
          <button className="cmd-btn cmd-icon-only" type="button" disabled={!selectedRepository?.path || !repoUsable} onClick={handleOpenExplorer} aria-label={t("command.openFolder")} title={t("command.openFolder")}>
            <FolderIcon />
          </button>
          <button className="cmd-btn cmd-icon-only" type="button" disabled={!selectedRepository?.path || !repoUsable || isOpeningTerminal} onClick={handleOpenTerminal} aria-label={t("command.openTerminal")} title={t("command.openTerminal")}>
            <TerminalIcon />
          </button>
        </div>

        <div className="cmd-text-actions">
          <span className="cmd-divider" />

        {isGitRepo ? (
          <div className="cmd-group">
            <button className="cmd-btn" type="button" disabled={!selectedRepository || !repoUsable || isFetching} onClick={handleGitFetch} title={t("command.fetch")}>
              <span>{t("command.fetch")}</span>
            </button>
            <div className="cmd-stash-wrap" ref={stashMenuRef}>
              <button className="cmd-btn" type="button" disabled={!selectedRepository || !repoUsable} onClick={() => setIsStashMenuOpen(!isStashMenuOpen)} title={t("command.stash")}>
                <span>{t("command.stash")}</span><ChevronDown />
              </button>
              {isStashMenuOpen ? (
                <div className="stash-menu-dropdown">
                  <button type="button" onClick={handleStashPush}><StashIcon /><span>{t("command.stashPush")}</span></button>
                  <button type="button" onClick={handleStashPop}><StashIcon /><span>{t("command.stashPop")}</span></button>
                  <div className="stash-menu-divider" />
                  <div className="stash-menu-label">{t("command.stash")}</div>
                  {stashEntries.length === 0 ? <div className="stash-menu-empty">{t("command.stashEmpty")}</div>
                  : stashEntries.slice(0, 5).map((entry) => (
                    <div className="stash-menu-item" key={entry.index}>
                      <span className="stash-menu-msg">{entry.message.length > 30 ? entry.message.slice(0, 30) + "…" : entry.message}</span>
                      <button className="stash-menu-drop-btn cmd-danger" type="button" onClick={() => handleStashDrop(entry.index)} title={t("command.stashDrop")}>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {isSvnRepo ? (
          <div className="cmd-group">
            <button className="cmd-btn cmd-btn-warn" type="button" disabled={!selectedRepository || !repoUsable || isCleaningUp} onClick={handleSvnCleanup} title={t("command.cleanup")}>
              <span>{t("command.cleanup")}</span>
            </button>
            <button className="cmd-btn cmd-btn-danger" type="button" disabled={!selectedRepository || !repoUsable || isLoading}
              onClick={() => setIsResetConfirmOpen(true)} title={t("contextMenu.forceUpdate")}>
              <span>{t("contextMenu.forceUpdate")}</span>
            </button>
          </div>
        ) : null}

        <div className="cmd-group">
          <button className="cmd-btn cmd-btn-accent" type="button" disabled={!selectedRepository || !repoUsable || isLoading} onClick={onUpdateRepository} title={t("command.update")}>
            <span>{t("command.update")}</span>
          </button>
          <button className="cmd-btn cmd-btn-primary" type="button" disabled={!canOpenCommitDialog || !repoUsable || isCommitLoading} onClick={onOpenCommitDialog} title={t("command.commit")}>
            <span>{t("command.commit")}</span>
          </button>
        </div>
        </div>
      </div>

      {/* ── Log 弹窗 ── */}
      <Modal open={isLogOpen} onClose={() => { setIsLogOpen(false); setExpandedIdx(null); }} labelledBy="git-log-title" className="git-log-modal">
        <ModalHeading eyebrow="History" title={t("command.logTitle")} titleId="git-log-title" onClose={() => { setIsLogOpen(false); setExpandedIdx(null); }} t={t} />
        <div className="git-log-list">
          {isLogLoading ? <p className="git-log-loading">{t("command.logLoading")}</p>
          : logs.length === 0 ? <p className="git-log-empty">{t("command.logEmpty")}</p>
          : logs.map((entry, idx) => {
              const isExpanded = expandedIdx === idx;
              const detail = detailCache[entry.hash];
              const isLoading = detailLoading === entry.hash;
              return (
                <div key={idx}>
                  <div
                    className={`git-log-item ${isExpanded ? "git-log-item--expanded" : ""}`}
                    onClick={() => handleLogItemClick(idx)}
                    onContextMenu={(e) => handleLogContextMenu(e, idx)}
                  >
                    <code className="git-log-hash">{entry.hash.slice(0, 7)}</code>
                    <strong className="git-log-msg">{entry.message}</strong>
                    <div className="git-log-meta">
                      <span>{entry.author}</span>
                      <time>{formatLogDate(entry.date)}</time>
                    </div>
                  </div>
                  {isExpanded ? (
                    <div className="git-log-detail">
                      {isLoading ? (
                        <p className="git-log-detail-loading">Loading…</p>
                      ) : detail ? (
                        <CommitDiffSection diff={detail.diff} files={detail.files} t={t} />
                      ) : (
                        <p className="git-log-detail-empty">Failed to load details</p>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
        </div>

        {/* ── Log context menu ── */}
        {logMenu ? (
          <div className="context-menu" ref={logMenuRef} style={{ left: logMenu.x, top: logMenu.y, position: "fixed", zIndex: 9999 }}>
            <button type="button" onClick={() => { handleLogItemClick(logs.indexOf(logMenu.entry)); closeLogMenu(); }}>
              {t("ui.viewDetail")}
            </button>
            <button type="button" onClick={handleCopyHash}>
              {t("ui.copyRevision")}
            </button>
          </div>
        ) : null}
      </Modal>

      <ForceUpdateConfirmDialog
        open={isResetConfirmOpen}
        repositoryName={selectedRepository?.name}
        repositoryPath={selectedRepository?.path}
        onClose={() => setIsResetConfirmOpen(false)}
        onConfirm={() => {
          setIsResetConfirmOpen(false);
          onForceUpdateRepository();
        }}
        t={t}
      />
    </header>
  );
}

function formatLogDate(dateStr: string) {
  try { return new Date(dateStr).toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); }
  catch { return dateStr; }
}
