import { useEffect, useState } from "react";
import type { GitCommitLog, RemoteUpdateStatus, Repository } from "../../lib/api";
import { gitLog, svnLog } from "../../lib/api";
import type { Translator } from "../../lib/i18n";
import { getEmptyStateCopy, formatRemoteUrlForDisplay, getVcsDescriptions } from "../../lib/utils";

interface RepositorySummaryPanelProps {
  selectedRepository: Repository | undefined;
  currentReviewState: string;
  currentChangeCount: number;
  t: Translator;
  latestSvnRevision?: string | null;
  onResolveRevision?: (repoId: number, revision: string) => void;
  remoteBehind?: RemoteUpdateStatus | null;
  onRemoteUpdate?: () => void;
}

// SVN revision 可能带前导 r（r689），也可能只是数字（101）；其余一律算解析不出
function parseRevisionNumber(value: string | null | undefined): number | null {
  if (!value) return null;
  const digits = value.trim().replace(/^r/i, "");
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="meta-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function RepositorySummaryPanel({
  selectedRepository,
  currentReviewState,
  currentChangeCount,
  t,
  latestSvnRevision,
  onResolveRevision,
  remoteBehind,
  onRemoteUpdate,
}: RepositorySummaryPanelProps) {
  const [gitLogs, setGitLogs] = useState<GitCommitLog[]>([]);
  const [isLogLoading, setIsLogLoading] = useState(false);
  const [showLog, setShowLog] = useState(false);

  const isGitRepo = selectedRepository?.vcsType === "git" || selectedRepository?.vcsType === "mixed";
  const isSvnRepo = selectedRepository?.vcsType === "svn" || selectedRepository?.vcsType === "mixed";
  const workCopyRevision = selectedRepository?.branchOrRevision || null;
  const remoteLatestRevision = latestSvnRevision || null;

  const workCopyNumber = parseRevisionNumber(workCopyRevision);
  const remoteLatestNumber = parseRevisionNumber(remoteLatestRevision);
  const behindCount =
    workCopyNumber !== null && remoteLatestNumber !== null && remoteLatestNumber - workCopyNumber > 0
      ? remoteLatestNumber - workCopyNumber
      : null;

  useEffect(() => {
    if (!selectedRepository || !showLog) return;
    setIsLogLoading(true); setGitLogs([]);
    const load = async () => {
      const id = selectedRepository.id;
      if (isGitRepo) try { setGitLogs(await gitLog(id, 10)); } catch { /* ignore */ }
      if (isSvnRepo) try {
        const logs = await svnLog(id, 10);
        setGitLogs(logs.map((l) => ({ hash: `r${l.revision}`, author: l.author, date: l.date, message: l.message })));
        if (logs.length > 0) onResolveRevision?.(id, `r${logs[0].revision}`);
      } catch { /* ignore */ }
      setIsLogLoading(false);
    };
    load();
  }, [selectedRepository?.id, showLog, isGitRepo, isSvnRepo]);

  useEffect(() => {
    if (!selectedRepository || !isSvnRepo || showLog) return;
    let cancelled = false;
    const id = selectedRepository.id;
    svnLog(id, 1).then((logs) => { if (!cancelled && logs.length > 0) onResolveRevision?.(id, `r${logs[0].revision}`); }).catch(() => {});
    return () => { cancelled = true; };
  }, [selectedRepository?.id]);

  return (
    <section className="panel repository-summary-panel">
      {selectedRepository ? (
        <div className="repository-summary-body">
          <dl className="metadata metadata-grid">
            <MetaRow label={t("review.path")}>
              <span className="meta-path">{selectedRepository.path}</span>
            </MetaRow>
            <MetaRow label={t("review.remote")}>
              <span className="remote-url-value" title={formatRemoteUrlForDisplay(selectedRepository.remoteUrl, t("repo.notDetected"))}>
                <span className="remote-url-text">{formatRemoteUrlForDisplay(selectedRepository.remoteUrl, t("repo.notDetected"))}</span>
                <CopyButton value={selectedRepository.remoteUrl ?? ""} title={t("review.copyRemote")} />
              </span>
            </MetaRow>
            <MetaRow label={t("review.workCopy")}>
              <span className="meta-branch">{workCopyRevision ?? t("review.notDetected")}</span>
              <span className="meta-changes">{currentChangeCount} {t("command.changes")}</span>
            </MetaRow>
            {workCopyRevision || remoteLatestRevision ? (
              <MetaRow label={t("review.remoteLatest")}>
                <span className="meta-latest">{remoteLatestRevision ?? t("review.notDetected")}</span>
              </MetaRow>
            ) : null}
          </dl>

          {remoteBehind ? (
            <div className="remote-behind-bar">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
              <span className="remote-behind-text">
                {behindCount !== null
                  ? t("notification.behind", { count: behindCount })
                  : remoteBehind.details ?? t("notification.remoteUpdateAvailable")}
              </span>
              <button type="button" className="remote-behind-update-btn" onClick={() => onRemoteUpdate?.()}>
                {t("notification.updateNow")}
              </button>
            </div>
          ) : null}

          {selectedRepository.notes ? (
            <div className="repo-notes">
              <span className="repo-notes-label">{t("summary.notes")}</span>
              <p>{selectedRepository.notes}</p>
            </div>
          ) : null}

          <div className="repo-log-section">
            <button className="repo-log-toggle" type="button" onClick={() => setShowLog(!showLog)}>
              <svg className="repo-log-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
                style={{ transform: showLog ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 150ms ease" }}>
                <polyline points="9 18 15 12 9 6" />
              </svg>
              {t("summary.recentCommits")} {isLogLoading ? "…" : gitLogs.length}
            </button>
            {showLog ? (
              <div className="repo-log-list">
                {isLogLoading ? <p className="repo-log-loading">{t("summary.loading")}</p>
                : gitLogs.length === 0 ? <p className="repo-log-empty">{t("summary.noCommits")}</p>
                : gitLogs.map((entry, idx) => (
                    <div className="repo-log-item" key={idx}>
                      <code className="repo-log-hash">{entry.hash}</code>
                      <div className="repo-log-main">
                        <strong className="repo-log-msg">{entry.message}</strong>
                        <div className="repo-log-meta">
                          <span>{entry.author}</span>
                          <time>{formatDate(entry.date)}</time>
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="review-empty">
          <h3>{getEmptyStateCopy(t).title}</h3>
          <p>{getEmptyStateCopy(t).body}</p>
        </div>
      )}
    </section>
  );
}

function formatDate(dateStr: string) {
  try {
    const date = new Date(dateStr);
    return date.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch { return dateStr; }
}

function CopyButton({ value, title }: { value: string; title: string }) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
  }
  return (
    <button type="button" className="remote-url-copy" onClick={handleCopy} aria-label={title} title={title}>
      {copied ? (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
      ) : (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
      )}
    </button>
  );
}
