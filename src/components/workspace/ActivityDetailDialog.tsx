import { useEffect, useMemo, useState } from "react";
import {
  gitLog,
  svnLog,
  type ChangeItem,
  type OperationLog,
  type OperationResult,
  type Repository,
} from "../../lib/api";
import type { Translator } from "../../lib/i18n";
import { ChangeBadge } from "../shared/ChangeBadge";
import { Modal, ModalHeading } from "../shared/Modal";
import { ActivityItemDetailDialog, type ActivityDetailItem } from "./ActivityItemDetailDialog";

interface ActivityDetailDialogProps {
  open: boolean;
  onClose: () => void;
  repository: Repository | undefined;
  svnChanges: ChangeItem[];
  operationResults: OperationResult[];
  persistedLogs: OperationLog[];
  t: Translator;
  onOpenChangeDiff?: (change: ChangeItem) => void;
}

interface HistoryEntry {
  key: string;
  label: string;
  author: string;
  date: string;
  message: string;
}

interface LocalActivityEntry {
  key: string;
  operation: string;
  summary: string;
  success: boolean;
  time: string;
  output: string;
  warning: string | null;
  vcsType: OperationResult["vcsType"];
}

function formatTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ActivityDetailDialog({
  open,
  onClose,
  repository,
  svnChanges,
  operationResults,
  persistedLogs,
  t,
  onOpenChangeDiff,
}: ActivityDetailDialogProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<ActivityDetailItem | null>(null);

  useEffect(() => {
    if (!open || !repository) {
      setEntries([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    async function load() {
      try {
        if (repository!.vcsType === "svn") {
          const logs = await svnLog(repository!.id, 500);
          if (!cancelled) {
            setEntries(
              logs.map((entry) => ({
                key: `r${entry.revision}`,
                label: `r${entry.revision}`,
                author: entry.author,
                date: entry.date,
                message: entry.message,
              })),
            );
          }
          return;
        }

        try {
          const logs = await gitLog(repository!.id, 500);
          if (!cancelled) {
            setEntries(
              logs.map((entry) => ({
                key: entry.hash,
                label: entry.hash,
                author: entry.author,
                date: entry.date,
                message: entry.message,
              })),
            );
          }
          if (logs.length === 0 && repository!.vcsType === "mixed") {
            const svnEntries = await svnLog(repository!.id, 500);
            if (!cancelled) {
              setEntries(
                svnEntries.map((entry) => ({
                  key: `r${entry.revision}`,
                  label: `r${entry.revision}`,
                  author: entry.author,
                  date: entry.date,
                  message: entry.message,
                })),
              );
            }
          }
        } catch (gitError) {
          if (repository!.vcsType !== "mixed") throw gitError;
          const logs = await svnLog(repository!.id, 500);
          if (!cancelled) {
            setEntries(
              logs.map((entry) => ({
                key: `r${entry.revision}`,
                label: `r${entry.revision}`,
                author: entry.author,
                date: entry.date,
                message: entry.message,
              })),
            );
          }
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : String(loadError));
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, repository?.id, repository?.vcsType]);

  const localActivity = useMemo<LocalActivityEntry[]>(() => {
    const current: LocalActivityEntry[] = operationResults
      .filter((result) => result.vcsType === "svn")
      .map((result, index) => ({
        key: `current-${index}`,
        operation: result.operation,
        summary: result.summary || result.operation,
        success: result.success,
        time: t("mission.justNow"),
        output: result.output,
        warning: result.warning,
        vcsType: result.vcsType,
      }));
    const persisted: LocalActivityEntry[] = persistedLogs
      .filter((log) => log.vcsType === "svn")
      .map((log) => ({
        key: `log-${log.id}`,
        operation: log.operation,
        summary: log.summary || log.operation,
        success: log.success,
        time: formatTime(log.createdAt),
        output: log.output,
        warning: log.warning,
        vcsType: log.vcsType,
      }));
    return [...current, ...persisted];
  }, [operationResults, persistedLogs, t]);

  function openCommit(entry: HistoryEntry) {
    setSelectedItem({
      kind: "commit",
      label: entry.label,
      author: entry.author,
      date: entry.date,
      message: entry.message,
    });
  }

  function openOperation(entry: LocalActivityEntry) {
    setSelectedItem({
      kind: "operation",
      operation: entry.operation,
      summary: entry.summary,
      success: entry.success,
      time: entry.time,
      output: entry.output,
      warning: entry.warning,
      vcsType: entry.vcsType,
    });
  }

  function closeAll() {
    setSelectedItem(null);
    onClose();
  }

  return (
    <>
      <Modal open={open} onClose={closeAll} labelledBy="activity-detail-title" className="app-dialog activity-dialog">
        <ModalHeading
          eyebrow="History"
          title={t("mission.activityDetails")}
          titleId="activity-detail-title"
          onClose={closeAll}
          t={t}
        />
        <div className="activity-dialog-body">
          <section className="activity-column activity-history">
            <header className="activity-column-head">
              <strong>{t("mission.commitHistory")}</strong>
              <span>{isLoading ? t("general.loading") : entries.length}</span>
            </header>
            <div className="activity-history-list">
              {isLoading ? <p className="activity-empty-line">{t("general.loading")}</p>
              : error ? <p className="activity-empty-line">{error}</p>
              : entries.length === 0 ? <p className="activity-empty-line">{t("mission.noHistory")}</p>
              : entries.map((entry) => (
                <article
                  className="activity-history-row"
                  key={entry.key}
                  role="button"
                  tabIndex={0}
                  title={t("activity.doubleClick")}
                  onDoubleClick={() => openCommit(entry)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openCommit(entry);
                    }
                  }}
                >
                  <div className="activity-history-top">
                    <span className="activity-history-id">{entry.label}</span>
                    <span className="activity-history-date">{entry.date}</span>
                  </div>
                  <p className="activity-history-message">{entry.message || "—"}</p>
                  <span className="activity-history-author">{entry.author || "—"}</span>
                </article>
              ))}
            </div>
          </section>

          <section className="activity-column activity-svn">
            <header className="activity-column-head">
              <strong>{t("mission.localSvnActivity")}</strong>
              <span>{svnChanges.length + localActivity.length}</span>
            </header>
            <div className="activity-svn-scroll">
              <h4 className="activity-subhead">
                <span>{t("mission.workingCopyChanges")}</span>
                <small>{svnChanges.length}</small>
              </h4>
              {svnChanges.length === 0 ? <p className="activity-empty-line">{t("mission.noSvnChanges")}</p> : (
                <div className="activity-svn-changes">
                  {svnChanges.map((change) => (
                    <div
                      className="activity-svn-change"
                      key={`${change.path}-${change.status}`}
                      role="button"
                      tabIndex={0}
                      title={t("activity.doubleClick")}
                      onDoubleClick={() => setSelectedItem({ kind: "change", change })}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedItem({ kind: "change", change });
                        }
                      }}
                    >
                      <ChangeBadge status={change.status} t={t} isDir={change.isDir} />
                      <span className="activity-svn-path" title={change.path}>{change.path}</span>
                    </div>
                  ))}
                </div>
              )}

              <h4 className="activity-subhead">
                <span>{t("mission.recentSvnOperations")}</span>
                <small>{localActivity.length}</small>
              </h4>
              {localActivity.length === 0 ? <p className="activity-empty-line">{t("mission.noSvnOperations")}</p> : (
                <div className="activity-svn-ops">
                  {localActivity.map((entry) => (
                    <div
                      className="activity-svn-op"
                      key={entry.key}
                      role="button"
                      tabIndex={0}
                      title={t("activity.doubleClick")}
                      onDoubleClick={() => openOperation(entry)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openOperation(entry);
                        }
                      }}
                    >
                      <span className={`activity-svn-dot ${entry.success ? "ok" : "fail"}`} />
                      <div className="activity-svn-op-copy">
                        <strong>{entry.summary}</strong>
                        <span>{entry.operation} · {entry.time}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </Modal>

      <ActivityItemDetailDialog
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        item={selectedItem}
        repository={repository}
        t={t}
        onOpenChangeDiff={onOpenChangeDiff ? (change) => {
          setSelectedItem(null);
          onOpenChangeDiff(change);
        } : undefined}
      />
    </>
  );
}
