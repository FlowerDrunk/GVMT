import { useCallback, useEffect, useRef, useState } from "react";
import type { Repository } from "../../lib/api";
import {
  getQualityScripts,
  saveQualityScript,
  deleteQualityScript,
  runQualityScript,
  runAllQualityScripts,
  isTauriRuntime,
  QUALITY_SCRIPT_TEMPLATES,
  type QualityScript,
  type QualityScriptOutputEvent,
  type QualityScriptResult,
} from "../../lib/api";
import type { Translator } from "../../lib/i18n";
import { GitHubPanel } from "../workspace/GitHubPanel";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { Modal, ModalHeading } from "../shared/Modal";
import { ThemedSelect } from "../shared/ThemedSelect";

interface ReviewPaneProps {
  selectedRepository: Repository | undefined;
  busy?: boolean;
  onScriptsChanged?: () => void;
  trackRun?: <T extends QualityScriptResult | QualityScriptResult[]>(action: () => Promise<T>) => Promise<T>;
  t: Translator;
}

export function ReviewPane({ selectedRepository, t }: ReviewPaneProps) {
  const isGitRepo =
    selectedRepository?.vcsType === "git" || selectedRepository?.vcsType === "mixed";

  return (
    <aside className="context-pane review-pane">
      <QualityScriptsCard selectedRepository={selectedRepository} t={t} />
      {isGitRepo ? (
        <ReviewCard
          icon={<GitHubIcon />}
          title="GitHub"
          summary={selectedRepository?.remoteUrl ? formatGhSummary(selectedRepository.remoteUrl) : null}
          t={t}
        >
          <GitHubPanel selectedRepository={selectedRepository} t={t} />
        </ReviewCard>
      ) : null}
    </aside>
  );
}

// ── ReviewCard wrapper ──────────────────────────────────────────────────

function ReviewCard({ icon, title, summary, children }: {
  icon: React.ReactNode;
  title: string;
  summary?: string | null;
  children: React.ReactNode;
  t: Translator;
}) {
  const [open, setOpen] = useState(false);

  return (
    <section className="review-card">
      <button className="review-card-header" type="button" onClick={() => setOpen(!open)}>
        <span className="review-card-icon">{icon}</span>
        <strong className="review-card-title">{title}</strong>
        {summary ? <span className="review-card-summary">{summary}</span> : null}
        <span className="review-card-arrow" data-open={open}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </span>
      </button>
      {open ? <div className="review-card-body">{children}</div> : null}
    </section>
  );
}

function GitHubIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
    </svg>
  );
}

function formatGhSummary(remoteUrl: string): string {
  const parts = remoteUrl.split("/");
  return parts.slice(-2).join("/").replace(".git", "");
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ── Quality Scripts Card ────────────────────────────────────────────────

export function QualityScriptsCard(props: ReviewPaneProps) {
  return <RepositoryScripts key={props.selectedRepository?.id} {...props} />;
}

function RepositoryScripts({ selectedRepository, t, trackRun, busy, onScriptsChanged }: ReviewPaneProps) {
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editorError, setEditorError] = useState("");
  const [saving, setSaving] = useState(false);
  const loadId = useRef(0);
  const scriptIds = useRef(new Set<number>());
  const [scripts, setScripts] = useState<QualityScript[]>([]);
  const [results, setResults] = useState<Partial<Record<number, QualityScriptResult>>>({});
  const [liveLogs, setLiveLogs] = useState<Partial<Record<number, string[]>>>({});
  const [openLogIds, setOpenLogIds] = useState<Set<number>>(new Set());
  const [runningIds, setRunningIds] = useState<Set<number>>(new Set());
  const finishedRunsRef = useRef<Set<number>>(new Set());
  const [cardOpen, setCardOpen] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingScript, setEditingScript] = useState<QualityScript | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftShell, setDraftShell] = useState<"cmd" | "powershell">("cmd");
  const [draftScript, setDraftScript] = useState("");
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [showTemplates, setShowTemplates] = useState(false);

  const loadScripts = useCallback(async () => {
    if (!selectedRepository) { setLoading(false); return; }
    const id = ++loadId.current;
    setLoading(true);
    setLoadError("");
    try {
      const data = await getQualityScripts(selectedRepository.id);
      if (id !== loadId.current) return;
      const scripts = Array.isArray(data) ? data : [];
      scriptIds.current = new Set(scripts.map(script => script.id));
      setScripts(scripts);
    } catch (error) {
      if (id === loadId.current) setLoadError(String(error));
    } finally {
      if (id === loadId.current) setLoading(false);
    }
  }, [selectedRepository?.id]);

  // A job can finish while the user is viewing another repository.
  useEffect(() => {
    if (!busy || !scriptIds.current.size) void loadScripts();
  }, [loadScripts, busy]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<QualityScriptOutputEvent>("quality-script-output", (event) => {
          const { scriptId, line } = event.payload;
          if (disposed || !scriptIds.current.has(scriptId) || finishedRunsRef.current.has(scriptId)) return;
          setLiveLogs((current) => {
            const next = [...(current[scriptId] ?? []), line];
            return { ...current, [scriptId]: next.length > 5000 ? next.slice(-5000) : next };
          });
        }),
      )
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  function openLog(id: number) {
    setOpenLogIds((current) => new Set(current).add(id));
  }

  function toggleLog(id: number) {
    setOpenLogIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function fillOutputFromResult(scriptId: number, output: string) {
    finishedRunsRef.current.add(scriptId);
    setLiveLogs((current) => ({
      ...current,
      [scriptId]: output ? output.split(/\r?\n/) : [],
    }));
  }

  async function handleRun(id: number) {
    finishedRunsRef.current.delete(id);
    setRunningIds((s) => new Set(s).add(id));
    setLiveLogs((current) => ({ ...current, [id]: [] }));
    openLog(id);
    setCardOpen(true);
    try {
      const result = await (trackRun ? trackRun(() => runQualityScript(id)) : runQualityScript(id));
      setResults((r) => ({ ...r, [id]: result }));
      fillOutputFromResult(id, result.output);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      finishedRunsRef.current.add(id);
      setResults((r) => ({ ...r, [id]: { scriptId: id, success: false, output: message, durationMs: 0 } }));
      setLiveLogs((current) => ({ ...current, [id]: [message] }));
    }
    setRunningIds((s) => { const next = new Set(s); next.delete(id); return next; });
    if (!trackRun) void loadScripts();
  }

  async function handleRunAll() {
    if (!selectedRepository) return;
    const enabled = scripts.filter((s) => s.enabled);
    for (const script of enabled) finishedRunsRef.current.delete(script.id);
    setRunningIds(new Set(enabled.map((s) => s.id)));
    setLiveLogs((current) => {
      const next = { ...current };
      for (const script of enabled) next[script.id] = [];
      return next;
    });
    setOpenLogIds((current) => {
      const next = new Set(current);
      for (const script of enabled) next.add(script.id);
      return next;
    });
    setCardOpen(true);
    try {
      const run = () => runAllQualityScripts(selectedRepository.id);
      const allResults = await (trackRun ? trackRun(run) : run());
      for (const r of allResults) {
        setResults((prev) => ({ ...prev, [r.scriptId]: r }));
        fillOutputFromResult(r.scriptId, r.output);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      for (const script of enabled) finishedRunsRef.current.add(script.id);
      if (enabled[0]) {
        setResults((prev) => ({ ...prev, [enabled[0].id]: { scriptId: enabled[0].id, success: false, output: message, durationMs: 0 } }));
        setLiveLogs((current) => ({ ...current, [enabled[0].id]: [message] }));
      }
    }
    setRunningIds(new Set());
    if (!trackRun) void loadScripts();
  }

  function startAdd() {
    setEditingScript(null);
    setDraftName("");
    setDraftShell("cmd");
    setDraftScript("");
    setDraftEnabled(true);
    setShowTemplates(false);
    setEditorError("");
    setEditorOpen(true);
  }

  function startEdit(script: QualityScript) {
    setEditingScript(script);
    setDraftName(script.name);
    setDraftShell(script.shell);
    setDraftScript(script.script);
    setDraftEnabled(script.enabled);
    setShowTemplates(false);
    setEditorError("");
    setEditorOpen(true);
  }

  function closeEditor() {
    if (saving) return;
    setEditorOpen(false);
    setEditingScript(null);
    setShowTemplates(false);
  }

  async function updateScript(remove = false) {
    if (!selectedRepository || saving || busy) return;
    if (remove && (!editingScript || !window.confirm(t("review.deleteScriptConfirm")))) return;
    setSaving(true);
    setEditorError("");
    try {
      if (remove && editingScript) await deleteQualityScript(editingScript.id);
      else await saveQualityScript({
        id: editingScript?.id,
        repositoryId: selectedRepository.id,
        name: draftName.trim(),
        enabled: draftEnabled,
        shell: draftShell,
        script: draftScript,
      });
      if (editingScript) {
        const { id } = editingScript;
        setResults((current) => { const next = { ...current }; delete next[id]; return next; });
        setLiveLogs((current) => { const next = { ...current }; delete next[id]; return next; });
      }
      closeEditor();
      onScriptsChanged?.();
      void loadScripts();
    } catch (error) {
      setEditorError(String(error));
    } finally {
      setSaving(false);
    }
  }

  function applyTemplate(name: string, shell: "cmd" | "powershell", script: string) {
    setDraftName(name);
    setDraftShell(shell);
    setDraftScript(script);
    setShowTemplates(false);
  }

  const passCount = scripts.filter((s) => results[s.id]?.success ?? s.lastStatus === "pass").length;
  const failCount = scripts.filter((s) => {
    const result = results[s.id];
    return result ? !result.success : s.lastStatus === "fail";
  }).length;
  const enabledCount = scripts.filter((s) => s.enabled).length;
  const summary = scripts.length > 0 ? `${passCount} ${t("review.passed")} / ${failCount} ${t("review.failed")}` : null;
  const isRunningAll = runningIds.size > 0;
  const blocked = busy || saving || loading || !!loadError || isRunningAll;

  return (
    <>
      <section className="review-card quality-review-card">
        <div className="review-card-header">
          <button className="review-card-toggle" type="button" aria-expanded={cardOpen} onClick={() => setCardOpen(!cardOpen)}>
            <span className="review-card-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
            </span>
            <strong className="review-card-title">{t("review.qualityScripts")}</strong>
            {summary ? <span className="review-card-summary">{summary}</span> : null}
            <span className="review-card-arrow" data-open={cardOpen}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </span>
          </button>
        </div>
        {cardOpen ? (
          <div className="review-card-body quality-review-body">
            <div className="quality-overview">
              <div className="quality-overview-item">
                <strong>{scripts.length}</strong>
                <span>{t("review.scriptLabel")}</span>
              </div>
              <div className="quality-overview-item">
                <strong>{enabledCount}</strong>
                <span>{t("review.enabledScripts")}</span>
              </div>
              <div className="quality-overview-item pass">
                <strong>{passCount}</strong>
                <span>{t("review.passed")}</span>
              </div>
              <div className="quality-overview-item fail">
                <strong>{failCount}</strong>
                <span>{t("review.failed")}</span>
              </div>
            </div>

            <div className="quality-toolbar">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={handleRunAll}
                disabled={!selectedRepository || enabledCount === 0 || blocked}
              >
                {isRunningAll ? t("general.loading") : t("review.runAll")}
              </Button>
              <span className="quality-toolbar-spacer" />
              <Button variant="secondary" size="sm" type="button" onClick={startAdd} disabled={!selectedRepository || blocked}>
                + {t("review.addScript")}
              </Button>
            </div>

            <div className="quality-script-list">
              {loadError ? (
                <div className="quality-script-empty" role="alert">
                  <p>{loadError}</p>
                  <Button variant="secondary" size="sm" onClick={() => void loadScripts()}>{t("error.retry")}</Button>
                </div>
              ) : loading && !scripts.length ? (
                <p role="status">{t("general.loading")}</p>
              ) : scripts.length === 0 ? (
                <div className="quality-script-empty">
                  <p>{selectedRepository ? t("review.noScripts") : t("review.notSelected")}</p>
                  {selectedRepository && !trackRun ? (
                    <Button variant="secondary" size="sm" type="button" onClick={startAdd}>
                      {t("review.addScript")}
                    </Button>
                  ) : null}
                </div>
              ) : (
                scripts.map((script) => {
                  const running = runningIds.has(script.id);
                  const result = results[script.id];
                  const status = running ? "running" : result ? (result.success ? "pass" : "fail") : script.lastStatus;
                  const statusLabel = status === "running"
                    ? t("general.loading")
                    : status === "pass"
                      ? t("review.passed")
                      : status === "fail"
                        ? t("review.failed")
                        : t("review.neverRun");
                  const duration = running ? null : result?.durationMs ?? script.lastDurationMs;
                  const savedOutput = running ? "" : result?.output ?? script.lastOutput ?? "";
                  const logLines = liveLogs[script.id] ?? (savedOutput ? savedOutput.split(/\r?\n/) : []);
                  const commandPreview = script.script.split(/\r?\n/)[0]?.trim() || "—";
                  return (
                    <article className={`quality-script-item ${status ?? "idle"} ${script.enabled ? "" : "disabled"}`} key={script.id}>
                      <div className="qsi-head">
                        <span className={`qsi-status-badge ${status ?? "idle"}`}>{statusLabel}</span>
                        <strong title={script.name}>{script.name}</strong>
                        <span className="qsi-shell">{script.shell === "cmd" ? "CMD" : "PowerShell"}</span>
                        {!script.enabled ? <span className="qsi-disabled">{t("review.disabled")}</span> : null}
                      </div>
                      <code className="qsi-command" title={script.script}>{commandPreview}</code>
                      <div className="qsi-meta">
                        {duration !== null ? <span>{duration}ms</span> : null}
                        <span>{t("review.outputLines", { count: logLines.length })}</span>
                        {script.updatedAt ? <span>{t("review.updatedAt", { time: formatTimestamp(script.updatedAt) })}</span> : null}
                      </div>
                      <div className="qsi-actions">
                        <Button
                          variant={script.enabled ? "default" : "secondary"}
                          size="sm"
                          type="button"
                          onClick={() => handleRun(script.id)}
                          disabled={blocked || !script.enabled}
                        >
                          {running ? t("general.loading") : t("review.run")}
                        </Button>
                        <Button variant="secondary" size="sm" type="button" aria-expanded={openLogIds.has(script.id)} onClick={() => toggleLog(script.id)}>
                          {openLogIds.has(script.id) ? t("review.hideLog") : t("review.viewLog")}
                        </Button>
                        <Button variant="ghost" size="sm" type="button" disabled={blocked} onClick={() => startEdit(script)}>
                          {t("review.edit")}
                        </Button>
                      </div>
                      {openLogIds.has(script.id) ? (
                        <ScriptLog lines={logLines} emptyLabel={running ? t("general.loading") : t("review.noOutput")} />
                      ) : null}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        ) : null}
      </section>

      <Modal
        open={editorOpen}
        onClose={closeEditor}
        labelledBy="quality-editor-title"
        className="app-dialog quality-editor-dialog"
      >
        <ModalHeading
          eyebrow={t("review.qualityScripts")}
          title={editingScript ? t("review.editScriptTitle") : t("review.addScript")}
          titleId="quality-editor-title"
          onClose={closeEditor}
          t={t}
        />
        <div className="quality-editor-body app-dialog-body">
          <label className="quality-field">
            <span>{t("review.scriptName")}</span>
            <input
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              placeholder={t("review.namePlaceholder")}
            />
          </label>

          <div className="quality-field-row">
            <label className="quality-field">
              <span>{t("review.shellLabel")}</span>
              <ThemedSelect
                value={draftShell}
                options={[
                  { value: "cmd", label: "CMD" },
                  { value: "powershell", label: "PowerShell" },
                ]}
                onChange={(value) => setDraftShell(value as "cmd" | "powershell")}
                ariaLabel={t("review.shellLabel")}
              />
            </label>
            <label className="quality-field quality-enabled-field">
              <span>{t("review.enabledLabel")}</span>
              <Switch checked={draftEnabled} onCheckedChange={setDraftEnabled} aria-label={t("review.enabledLabel")} />
            </label>
          </div>

          <div className="quality-field">
            <div className="quality-field-head">
              <span>{t("review.command")}</span>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => setShowTemplates((current) => !current)}
              >
                {t("review.fromTemplate")}
              </Button>
            </div>
            {showTemplates ? (
              <div className="quality-template-list">
                {QUALITY_SCRIPT_TEMPLATES.map((template, index) => (
                  <button
                    key={`${template.name}-${index}`}
                    type="button"
                    onClick={() => applyTemplate(template.name, template.shell, template.script)}
                  >
                    {template.name}
                  </button>
                ))}
              </div>
            ) : null}
            <textarea
              aria-label={t("review.command")}
              value={draftScript}
              onChange={(event) => setDraftScript(event.target.value)}
              placeholder={t("review.scriptPlaceholder")}
              rows={8}
            />
          </div>

          {editorError && <p role="alert" className="create-pr-error">{editorError}</p>}
          <div className="quality-editor-actions">
            {editingScript ? (
              <Button variant="ghost" size="sm" type="button" className="quality-delete-btn" disabled={saving} onClick={() => void updateScript(true)}>
                {t("review.deleteScript")}
              </Button>
            ) : null}
            <span className="quality-toolbar-spacer" />
            <Button variant="secondary" size="sm" type="button" onClick={closeEditor}>
              {t("commit.cancel")}
            </Button>
            <Button variant="default" size="sm" type="button" onClick={() => void updateScript()} disabled={saving || !draftName.trim() || !draftScript.trim()}>
              {t("review.save")}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

function ScriptLog({ lines, emptyLabel }: { lines: string[]; emptyLabel: string }) {
  const ref = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lines.length]);

  return (
    <pre className="qsi-log" ref={ref}>
      {lines.length > 0 ? lines.join("\n") : emptyLabel}
    </pre>
  );
}
