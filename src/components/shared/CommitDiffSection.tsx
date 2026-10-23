import { useMemo, useState } from "react";
import type { CommitFileChange } from "../../lib/api";
import type { Translator } from "../../lib/i18n";
import { ChangeBadge } from "./ChangeBadge";
import { DiffCodeBlock } from "./CodeBlock";
import { Modal, ModalHeading } from "./Modal";

interface DiffDialogFile {
  path: string;
  diff: string;
  changeType: string;
}

function parsePerFileDiffs(diff: string): { path: string; changeType: string; diff: string }[] {
  if (diff.includes("diff --git")) {
    const sections = diff.split(/(?=^diff --git )/m).filter((section) => section.includes("diff --git"));
    return sections.map((section) => {
      const headerMatch = section.match(/^diff --git a\/(.+) b\/(.+)$/m);
      const path = headerMatch?.[2]?.trim() ?? "";
      let changeType = "modified";
      if (section.includes("new file mode")) changeType = "added";
      else if (section.includes("deleted file mode")) changeType = "deleted";
      else if (section.includes("rename from")) changeType = "renamed";
      return { path, changeType, diff: section };
    });
  }
  if (diff.includes("Index: ")) {
    const sections = diff.split(/(?=^Index: )/m).filter((section) => section.includes("Index: "));
    return sections.map((section) => {
      const match = section.match(/^Index: (.+)$/m);
      const path = match?.[1]?.trim() ?? "";
      let changeType = "modified";
      if (section.includes("(added)")) changeType = "added";
      else if (section.includes("(deleted)")) changeType = "deleted";
      return { path, changeType, diff: section };
    });
  }
  return [];
}

export function CommitDiffSection({
  diff,
  files,
  t,
}: {
  diff: string;
  files: CommitFileChange[];
  t: Translator;
}) {
  const [diffDialogFile, setDiffDialogFile] = useState<DiffDialogFile | null>(null);
  const perFileDiffs = useMemo(() => parsePerFileDiffs(diff), [diff]);
  const groups = useMemo(() => {
    const map = new Map<string, { prefix: string; files: { path: string; name: string; changeType: string }[] }>();
    for (const file of perFileDiffs) {
      const clean = file.path.replace(/\\/g, "/");
      const lastSlash = clean.lastIndexOf("/");
      const dir = lastSlash > 0 ? clean.substring(0, lastSlash) : "";
      const name = lastSlash > 0 ? clean.substring(lastSlash + 1) : clean;
      const prefix = dir ? `${dir}/` : "";
      if (!map.has(prefix)) map.set(prefix, { prefix, files: [] });
      map.get(prefix)!.files.push({ path: file.path, name, changeType: file.changeType });
    }
    return [...map.values()].sort((a, b) => a.prefix.localeCompare(b.prefix));
  }, [perFileDiffs]);

  const hasValidPaths = perFileDiffs.some((file) => file.path);

  return (
    <>
      {perFileDiffs.length > 0 && hasValidPaths ? (
        <div className="git-log-diff-area">
          {groups.map((group) => (
            <div className="flat-group" key={group.prefix}>
              {group.prefix ? (
                <div className="flat-group-header" title={group.prefix}>
                  <svg className="flat-folder-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                  </svg>
                  <span>{group.prefix}</span>
                </div>
              ) : null}
              {group.files.map((file) => (
                <button
                  key={file.path}
                  className="change-row flat"
                  type="button"
                  title={file.path}
                  onClick={() => {
                    const entry = perFileDiffs.find((item) => item.path === file.path);
                    setDiffDialogFile({ path: file.path, diff: entry?.diff ?? diff, changeType: file.changeType });
                  }}
                >
                  <span className={`change-badge ${file.changeType}`}>{file.changeType}</span>
                  <span className="change-path">{file.name}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : files.length > 0 ? (
        <div className="git-log-files">
          <span className="git-log-files-label">{t("general.changedFiles", { count: files.length })}</span>
          <div className="git-log-files-list">
            {files.map((file) => (
              <span key={`${file.path}-${file.changeType}`} className={`change-badge ${file.changeType}`}>
                {file.path}
              </span>
            ))}
          </div>
        </div>
      ) : diff ? (
        <div className="git-log-diff-area">
          <button
            className="git-log-diff-toggle"
            type="button"
            onClick={() => setDiffDialogFile({ path: "__all__", diff, changeType: "modified" })}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
            {t("contextMenu.viewDiff")}
          </button>
        </div>
      ) : (
        <p className="git-log-detail-empty">{t("diff.empty")}</p>
      )}

      <Modal
        open={diffDialogFile !== null}
        onClose={() => setDiffDialogFile(null)}
        labelledBy="commit-diff-title"
        className="diff-dialog"
      >
        <ModalHeading
          eyebrow="Diff"
          title={diffDialogFile?.path ?? ""}
          titleId="commit-diff-title"
          onClose={() => setDiffDialogFile(null)}
          t={t}
        />
        <section className="diff-panel diff-dialog-body">
          {diffDialogFile ? (
            <div className="panel-title-row">
              <div className="diff-panel-heading">
                <ChangeBadge status={diffDialogFile.changeType as any} t={t} />
                <strong title={diffDialogFile.path}>{diffDialogFile.path}</strong>
              </div>
            </div>
          ) : null}
          <DiffCodeBlock content={diffDialogFile?.diff ?? ""} path={diffDialogFile?.path} />
        </section>
      </Modal>
    </>
  );
}
