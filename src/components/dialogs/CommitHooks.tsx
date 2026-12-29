import { useCallback, useEffect, useState } from "react";
import { getCommitHooks, saveCommitHooks, testHookScript, type CommitHook } from "../../lib/api";
import type { Translator } from "../../lib/i18n";
import { Modal, ModalHeading } from "../shared/Modal";
import { ThemedSelect } from "../shared/ThemedSelect";
import { Button } from "../ui/button";

type HookProps = { repositoryId: number | null; t: Translator };

export function CommitHooks(props: HookProps) {
  return <RepositoryHooks key={props.repositoryId} {...props} />;
}

function RepositoryHooks({ repositoryId, t }: HookProps) {
  // ── Hook settings ─────────────────────────────────────────────────────────
  const [hooks, setHooks] = useState<CommitHook[]>([]);
  const [hookDialogOpen, setHookDialogOpen] = useState(false);
  const [preEnabled, setPreEnabled] = useState(false);
  const [preShell, setPreShell] = useState<"cmd" | "powershell">("cmd");
  const [preScript, setPreScript] = useState("");
  const [postEnabled, setPostEnabled] = useState(false);
  const [postShell, setPostShell] = useState<"cmd" | "powershell">("cmd");
  const [postScript, setPostScript] = useState("");
  const [hookSaved, setHookSaved] = useState(false);
  const [hookError, setHookError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadHooks = useCallback(async () => {
    if (!repositoryId) {
      setHooks([]);
      return;
    }
    setPending(true);
    setHookError("");
    try {
      const data = await getCommitHooks(repositoryId);
      // hooks.find 在 render 中使用，畸形响应若直接入 state 会整树崩到错误边界
      const list = Array.isArray(data) ? data : [];
      setHooks(list);
      const pre = list.find((h) => h.hookType === "pre-commit");
      const post = list.find((h) => h.hookType === "post-commit");
      setPreEnabled(pre?.enabled ?? false);
      setPreShell(pre?.shell ?? "cmd");
      setPreScript(pre?.script ?? "");
      setPostEnabled(post?.enabled ?? false);
      setPostShell(post?.shell ?? "cmd");
      setPostScript(post?.script ?? "");
    } catch (error) {
      setHookError(String(error));
    } finally {
      setPending(false);
    }
  }, [repositoryId]);

  useEffect(() => {
    void loadHooks();
  }, [loadHooks]);
  useEffect(() => {
    if (!hookSaved) return;
    const timer = window.setTimeout(() => setHookSaved(false), 2000);
    return () => window.clearTimeout(timer);
  }, [hookSaved]);
  async function handleSaveHooks() {
    if (!repositoryId || saving) return;
    setHookSaved(false);
    setSaveError("");
    setSaving(true);
    try {
      await saveCommitHooks({
        repositoryId,
        hooks: [
          { hookType: "pre-commit", enabled: preEnabled, shell: preShell, script: preScript },
          { hookType: "post-commit", enabled: postEnabled, shell: postShell, script: postScript },
        ],
      });
      setHookSaved(true);
      await loadHooks();
    } catch (error) {
      setSaveError(String(error));
    } finally {
      setSaving(false);
    }
  }
  function closeHooks() {
    if (saving) return;
    setHookDialogOpen(false);
    setHookSaved(false);
    setSaveError("");
    void loadHooks();
  }

  const hookSummary = (() => {
    const pre = hooks.find((h) => h.hookType === "pre-commit");
    const post = hooks.find((h) => h.hookType === "post-commit");
    const hasPre = pre?.enabled && pre.script.trim();
    const hasPost = post?.enabled && post.script.trim();
    if (!hasPre && !hasPost) return null;
    const parts: string[] = [];
    if (hasPre) parts.push(`pre: ${pre.shell}`);
    if (hasPost) parts.push(`post: ${post.shell}`);
    return parts.join("  |  ");
  })();

  return (
    <>
      <div className="commit-hook-summary">
        {hookError ? (
          <span role="alert">{t("review.commitHooks")} · {hookError}</span>
        ) : hookSummary ? (
          <span className="commit-hook-enabled">{hookSummary}</span>
        ) : (
          <span className="commit-hook-disabled">{t("review.commitHooks")}: —</span>
        )}
        <Button
          variant="ghost"
          size="sm"
          type="button"
          aria-label={hookError ? t("error.retry") : t("review.commitHooks")}
          title={hookError ? t("error.retry") : t("review.commitHooks")}
          disabled={!repositoryId || pending}
          onClick={() => hookError ? void loadHooks() : setHookDialogOpen(true)}
        >
          {hookError ? t("error.retry") : <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>}
        </Button>
      </div>

      {/* Hook settings sub-dialog */}
      <Modal
        open={hookDialogOpen}
        onClose={closeHooks}
        labelledBy="hook-dialog-title"
        className="hook-settings-dialog"
      >
        <ModalHeading
          eyebrow={t("review.commitHooks")}
          title={t("review.commitHooks")}
          titleId="hook-dialog-title"
          onClose={closeHooks}
          t={t}
        />
        <div className="hook-settings-body">
          <HookEditor
            repositoryId={repositoryId}
            title={t("review.preCommit")}
            enabled={preEnabled}
            shell={preShell}
            script={preScript}
            onEnabledChange={setPreEnabled}
            onShellChange={setPreShell}
            onScriptChange={setPreScript}
            t={t}
          />
          <HookEditor
            repositoryId={repositoryId}
            title={t("review.postCommit")}
            enabled={postEnabled}
            shell={postShell}
            script={postScript}
            onEnabledChange={setPostEnabled}
            onShellChange={setPostShell}
            onScriptChange={setPostScript}
            t={t}
          />
          {saveError && <p role="alert" className="create-pr-error">{saveError}</p>}
          <div className="modal-actions">
            {hookSaved ? <span className="hook-saved-msg">{t("review.saved")}</span> : null}
            <Button variant="secondary" onClick={closeHooks} type="button">
              {t("commit.cancel")}
            </Button>
            <Button variant="default" onClick={handleSaveHooks} disabled={saving || pending} type="button">
              {t("review.save")}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

function HookEditor({
  repositoryId,
  title,
  enabled,
  shell,
  script,
  onEnabledChange,
  onShellChange,
  onScriptChange,
  t,
}: {
  repositoryId: number | null;
  title: string;
  enabled: boolean;
  shell: "cmd" | "powershell";
  script: string;
  onEnabledChange: (v: boolean) => void;
  onShellChange: (v: "cmd" | "powershell") => void;
  onScriptChange: (v: string) => void;
  t: Translator;
}) {
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  async function handleTest() {
    if (!script.trim()) return;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testHookScript(repositoryId, shell, script);
      setTestResult(result.success ? `✓ ${result.output.slice(0, 500)}` : `✗ ${result.output.slice(0, 500)}`);
    } catch (e) {
      setTestResult(`✗ ${String(e)}`);
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="hook-editor" data-enabled={enabled}>
      <label className="hook-editor-header">
        <input type="checkbox" checked={enabled} onChange={(e) => onEnabledChange(e.target.checked)} />
        <span>{title}</span>
        <ThemedSelect
          className="hook-shell-select"
          value={shell}
          options={[
            { value: "cmd", label: "CMD" },
            { value: "powershell", label: "PowerShell" },
          ]}
          onChange={(value) => onShellChange(value as "cmd" | "powershell")}
          ariaLabel="Shell"
          disabled={!enabled}
        />
        <Button
          variant="ghost"
          size="sm"
          type="button"
          disabled={!enabled || !script.trim() || testing}
          onClick={handleTest}
        >
          {testing ? "…" : "测试"}
        </Button>
      </label>
      <textarea
        className="hook-editor-textarea"
        aria-label={title}
        value={script}
        onChange={(e) => onScriptChange(e.target.value)}
        placeholder={t("review.scriptPlaceholder")}
        disabled={!enabled}
        rows={4}
      />
      {testResult ? <pre className="hook-test-result">{testResult}</pre> : null}
    </div>
  );
}
