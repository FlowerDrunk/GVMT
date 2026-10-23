import { useEffect, useState } from "react";
import {
  type ChangeItem,
  type CommitDetail,
  type Repository,
  type VcsType,
} from "../../lib/api";
import { fetchCommitDetail } from "../../lib/commitDetail";
import { getVcsLabels } from "../../lib/constants";
import type { Translator } from "../../lib/i18n";
import { ChangeBadge } from "../shared/ChangeBadge";
import { CommitDiffSection } from "../shared/CommitDiffSection";
import { Modal, ModalHeading } from "../shared/Modal";
import { Button } from "../ui/button";

export type ActivityDetailItem =
  | { kind: "commit"; label: string; author: string; date: string; message: string }
  | { kind: "change"; change: ChangeItem }
  | {
      kind: "operation";
      operation: string;
      summary: string;
      success: boolean;
      time: string;
      output: string;
      warning: string | null;
      vcsType: VcsType;
    };

interface ActivityItemDetailDialogProps {
  open: boolean;
  onClose: () => void;
  item: ActivityDetailItem | null;
  repository: Repository | undefined;
  t: Translator;
  onOpenChangeDiff?: (change: ChangeItem) => void;
}

function CommitDetailBody({
  item,
  repository,
  t,
}: {
  item: Extract<ActivityDetailItem, { kind: "commit" }>;
  repository: Repository | undefined;
  t: Translator;
}) {
  const [detail, setDetail] = useState<CommitDetail | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!repository) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    const load = async () => {
      try {
        const result = await fetchCommitDetail(repository, item.label);
        if (!cancelled) setDetail(result);
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : String(loadError));
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [repository?.id, repository?.vcsType, item.label]);

  return (
    <div className="commit-detail-body app-dialog-body">
      <div className="commit-detail-head">
        <p className="commit-detail-message">{item.message || "—"}</p>
        <div className="commit-detail-meta">
          <span>{item.author || "—"}</span>
          <span>{item.date}</span>
        </div>
      </div>
      {isLoading ? <p className="activity-empty-line">{t("general.loading")}</p>
      : error ? <p className="activity-empty-line">{error}</p>
      : detail ? <CommitDiffSection diff={detail.diff} files={detail.files} t={t} />
      : null}
    </div>
  );
}

function ChangeDetailBody({
  change,
  t,
  onOpenChangeDiff,
}: {
  change: ChangeItem;
  t: Translator;
  onOpenChangeDiff?: (change: ChangeItem) => void;
}) {
  const vcsLabels = getVcsLabels(t);
  return (
    <div className="change-detail-body app-dialog-body">
      <div className="change-detail-badge-row">
        <ChangeBadge status={change.status} t={t} isDir={change.isDir} />
        <span className={`cmd-vcs-tag ${change.vcsType}`}>{vcsLabels[change.vcsType]}</span>
      </div>
      <dl className="change-detail-meta">
        <div>
          <dt>{t("activity.path")}</dt>
          <dd>{change.path}</dd>
        </div>
        <div>
          <dt>{t("activity.status")}</dt>
          <dd>{t(`change.${change.status}` as any)}</dd>
        </div>
        <div>
          <dt>{t("activity.vcs")}</dt>
          <dd>{vcsLabels[change.vcsType]}</dd>
        </div>
      </dl>
      {onOpenChangeDiff ? (
        <Button
          className="change-detail-action"
          variant="default"
          size="sm"
          onClick={() => onOpenChangeDiff(change)}
        >
          {t("activity.viewDiff")}
        </Button>
      ) : null}
    </div>
  );
}

function OperationDetailBody({
  item,
  t,
}: {
  item: Extract<ActivityDetailItem, { kind: "operation" }>;
  t: Translator;
}) {
  const vcsLabels = getVcsLabels(t);
  return (
    <div className="operation-detail-body app-dialog-body">
      <div className="operation-detail-head">
        <span className={`operation-detail-state ${item.success ? "ok" : "fail"}`}>
          {item.success ? t("review.passed") : t("review.failed")}
        </span>
        <strong>{item.summary}</strong>
      </div>
      <div className="operation-detail-meta">
        <span>{vcsLabels[item.vcsType]}</span>
        <span>{item.operation}</span>
        <span>{item.time}</span>
      </div>
      {item.warning ? <pre className="operation-detail-warning">{item.warning}</pre> : null}
      <div className="operation-detail-output">
        <h4 className="activity-subhead"><span>{t("activity.output")}</span></h4>
        <pre>{item.output || t("review.noOutput")}</pre>
      </div>
    </div>
  );
}

export function ActivityItemDetailDialog({
  open,
  onClose,
  item,
  repository,
  t,
  onOpenChangeDiff,
}: ActivityItemDetailDialogProps) {
  if (!item) return null;

  const className = item.kind === "commit"
    ? "app-dialog activity-item-dialog commit-detail-dialog"
    : item.kind === "change"
      ? "app-dialog activity-item-dialog change-detail-dialog"
      : "app-dialog activity-item-dialog operation-detail-dialog";
  const eyebrow = item.kind === "commit" ? "Commit" : item.kind === "change" ? "Change" : "Operation";
  const title = item.kind === "commit"
    ? item.label
    : item.kind === "change"
      ? item.change.path
      : item.operation;

  return (
    <Modal open={open} onClose={onClose} labelledBy="activity-item-detail-title" className={className}>
      <ModalHeading
        eyebrow={eyebrow}
        title={title}
        titleId="activity-item-detail-title"
        onClose={onClose}
        t={t}
      />
      {item.kind === "commit" ? <CommitDetailBody item={item} repository={repository} t={t} /> : null}
      {item.kind === "change" ? (
        <ChangeDetailBody
          change={item.change}
          t={t}
          onOpenChangeDiff={(change) => {
            onClose();
            onOpenChangeDiff?.(change);
          }}
        />
      ) : null}
      {item.kind === "operation" ? <OperationDetailBody item={item} t={t} /> : null}
    </Modal>
  );
}
