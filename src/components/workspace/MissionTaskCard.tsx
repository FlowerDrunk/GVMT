import type { RemoteUpdateStatus, Repository, RepositoryStatus } from "../../lib/api";
import { getVcsLabels } from "../../lib/constants";
import type { Translator } from "../../lib/i18n";

interface MissionTaskCardProps {
  repository: Repository | undefined;
  status: RepositoryStatus | null | undefined;
  remoteBehind: RemoteUpdateStatus | null;
  isLoading: boolean;
  t: Translator;
  onOpenCommit: () => void;
  onOpenReview: () => void;
  onUpdate: () => void;
  onRefresh: () => void;
}

export function MissionTaskCard({
  repository,
  status,
  remoteBehind,
  isLoading,
  t,
  onOpenCommit,
  onOpenReview,
  onUpdate,
  onRefresh,
}: MissionTaskCardProps) {
  const changeCount = status?.changes.length ?? 0;
  const hasChanges = changeCount > 0;
  const hasUpdate = Boolean(remoteBehind?.hasUpdates);
  const statusLoaded = Boolean(status);
  const vcsLabel = repository ? getVcsLabels(t)[repository.vcsType] : "";

  const title = !repository
    ? t("mission.selectRepo")
    : hasUpdate
      ? t("mission.taskUpdate")
      : hasChanges
        ? t("mission.taskCommit")
        : t("mission.taskCheck");
  const hint = !repository
    ? t("mission.selectRepo")
    : hasUpdate
      ? remoteBehind?.details || t("mission.remoteHint")
      : hasChanges
        ? t("mission.filesPending", { count: changeCount })
        : t("mission.cleanHint");
  const tone = !repository ? "empty" : hasUpdate ? "update" : hasChanges ? "commit" : !statusLoaded ? "loading" : "clean";
  const statusLabel = !repository
    ? "—"
    : !statusLoaded
      ? isLoading
        ? t("general.loading")
        : "—"
      : hasUpdate
        ? t("mission.statusUpdatable")
        : hasChanges
          ? t("mission.statusWaiting")
          : t("mission.statusReady");

  return (
    <section className={`mission-task-card ${tone}`} aria-label={t("mission.currentTask")}>
      <div className="mission-task-top">
        <div className="mission-task-heading">
          <span className="mission-eyebrow">{t("mission.currentTask")}</span>
          <div className="mission-title-row">
            <h2>{title}</h2>
            <span className={`mission-status ${tone}`}>
              <span className="mission-status-dot" />
              {statusLabel}
            </span>
          </div>
          <p className="mission-task-hint">{hint}</p>
        </div>
        {repository ? (
          <div className="mission-repo-meta">
            <strong>{repository.name}</strong>
            <span>{vcsLabel}</span>
            <span className="mono">{repository.branchOrRevision || "—"}</span>
          </div>
        ) : null}
      </div>

      {repository ? (
        <div className="mission-steps">
          <button className={`mission-step ${statusLoaded ? "done" : "active"}`} type="button" onClick={onRefresh}>
            <span className="mission-step-index">
              {statusLoaded ? (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m5 12 4 4L19 6" />
                </svg>
              ) : (
                "1"
              )}
            </span>
            <span className="mission-step-copy">
              <strong>{t("mission.stepWorkspace")}</strong>
              <small>{hasChanges ? t("mission.changesCount", { count: changeCount }) : t("mission.clean")}</small>
            </span>
            <span className="mission-step-meta">{isLoading ? t("general.loading") : statusLoaded ? "✓" : "—"}</span>
          </button>

          <button className="mission-step" type="button" onClick={onOpenReview}>
            <span className="mission-step-index">2</span>
            <span className="mission-step-copy">
              <strong>{t("mission.stepQuality")}</strong>
              <small>{t("mission.stepQualityHint")}</small>
            </span>
            <span className="mission-step-meta">→</span>
          </button>

          <button
            className={`mission-step ${hasUpdate || hasChanges ? "active" : statusLoaded ? "done" : ""}`}
            type="button"
            onClick={hasUpdate ? onUpdate : hasChanges ? onOpenCommit : statusLoaded ? onOpenReview : onRefresh}
          >
            <span className="mission-step-index">3</span>
            <span className="mission-step-copy">
              <strong>{hasUpdate ? t("mission.stepUpdate") : t("mission.stepCommit")}</strong>
              <small>
                {hasUpdate
                  ? t("mission.remoteHint")
                  : hasChanges
                    ? t("mission.filesPending", { count: changeCount })
                    : statusLoaded
                      ? t("mission.noChanges")
                      : isLoading
                        ? t("general.loading")
                        : "—"}
              </small>
            </span>
            <span className="mission-step-meta">{hasUpdate ? "!" : hasChanges ? "…" : statusLoaded ? "✓" : "—"}</span>
          </button>
        </div>
      ) : null}
    </section>
  );
}
