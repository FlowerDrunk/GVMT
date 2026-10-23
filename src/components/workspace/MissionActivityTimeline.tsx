import type { OperationLog, OperationResult } from "../../lib/api";
import { getVcsLabels } from "../../lib/constants";
import type { Translator } from "../../lib/i18n";

interface MissionActivityTimelineProps {
  operationResults: OperationResult[];
  persistedLogs: OperationLog[];
  t: Translator;
  onOpen: () => void;
}

interface TimelineItem {
  key: string;
  summary: string;
  operation: string;
  vcsType: OperationResult["vcsType"];
  success: boolean;
  time: string;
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

export function MissionActivityTimeline({ operationResults, persistedLogs, t, onOpen }: MissionActivityTimelineProps) {
  const vcsLabels = getVcsLabels(t);
  const current: TimelineItem[] = operationResults.map((result, index) => ({
    key: `current-${index}`,
    summary: result.summary || result.operation,
    operation: result.operation,
    vcsType: result.vcsType,
    success: result.success,
    time: t("mission.justNow"),
  }));
  const persisted: TimelineItem[] = persistedLogs.map((log) => ({
    key: `log-${log.id}`,
    summary: log.summary || log.operation,
    operation: log.operation,
    vcsType: log.vcsType,
    success: log.success,
    time: formatTime(log.createdAt),
  }));
  const items = [...current, ...persisted].slice(0, 6);

  return (
    <section
      className="mission-activity mission-timeline"
      role="button"
      tabIndex={0}
      aria-label={t("mission.activityDetails")}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="mission-section-head">
        <strong>{t("mission.activity")}</strong>
        <span>{t("mission.viewAll")}</span>
      </div>
      {items.length === 0 ? (
        <div className="mission-activity-empty">
          <span>{t("mission.activityHint")}</span>
          <span>{t("mission.noActivity")}</span>
        </div>
      ) : (
        <div className="mission-timeline-list">
          {items.map((item) => (
            <div className="mission-timeline-item" key={item.key}>
              <span className={`mission-timeline-dot ${item.success ? "ok" : "fail"}`} />
              <div className="mission-timeline-copy">
                <strong>{item.summary}</strong>
                <span>
                  <span className={`mission-vcs ${item.vcsType}`}>{vcsLabels[item.vcsType]}</span>
                  <span className="mission-timeline-op">{item.operation}</span>
                  <span>{item.time}</span>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
