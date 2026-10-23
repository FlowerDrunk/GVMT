import type { AppSettings } from "../../hooks/useSettings";
import type { AppLanguage, Translator } from "../../lib/i18n";
import { Modal, ModalHeading } from "../shared/Modal";
import { ThemedSelect } from "../shared/ThemedSelect";
import { Switch } from "../ui/switch";
import { Button } from "../ui/button";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  t: Translator;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

export function SettingsDialog({
  open,
  onClose,
  settings,
  t,
  onUpdateSettings,
}: SettingsDialogProps) {
  const titleId = "settings-dialog-title";

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      className="app-dialog settings-dialog"
    >
      <ModalHeading
        eyebrow={t("settings.eyebrow")}
        title={t("settings.title")}
        titleId={titleId}
        onClose={onClose}
        t={t}
      />

      <div className="settings-sections">
        <section className="settings-section">
          <div className="settings-section-header">
            <svg className="settings-section-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
            <div>
              <h4>{t("settings.language")}</h4>
              <p>{t("settings.languageHelp")}</p>
            </div>
          </div>
          <div className="settings-control-row">
            <span className="settings-control-label">{t("settings.languageField")}</span>
            <ThemedSelect
              className="settings-select"
              value={settings.language}
              options={[
                { value: "zh-CN", label: "简体中文" },
                { value: "en-US", label: "English" },
              ]}
              onChange={(value) => onUpdateSettings({ language: value as AppLanguage })}
              ariaLabel={t("settings.languageField")}
            />
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section-header">
            <svg className="settings-section-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            <div>
              <h4>{t("settings.autoRefresh")}</h4>
              <p>{t("settings.autoRefreshHelp")}</p>
            </div>
          </div>
          <div className="settings-control-row">
            <span className="settings-control-label">{t("settings.enableAutoRefresh")}</span>
            <Switch
              checked={settings.autoRefresh}
              onCheckedChange={(checked) => onUpdateSettings({ autoRefresh: checked })}
            />
          </div>
          {settings.autoRefresh ? (
            <div className="settings-control-row">
              <span className="settings-control-label">{t("settings.refreshInterval")}</span>
              <ThemedSelect
                className="settings-select"
                value={String(settings.refreshIntervalMs)}
                options={[5000, 12000, 30000, 60000].map((seconds) => ({
                  value: String(seconds),
                  label: `${seconds / 1000} ${t("settings.seconds")}`,
                }))}
                onChange={(value) => onUpdateSettings({ refreshIntervalMs: Number(value) })}
                ariaLabel={t("settings.refreshInterval")}
              />
            </div>
          ) : null}
        </section>

        <section className="settings-section settings-section-wide">
          <div className="settings-section-header">
            <svg className="settings-section-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="2" width="20" height="20" rx="2" ry="2" />
              <line x1="7" y1="2" x2="7" y2="22" />
              <line x1="17" y1="2" x2="17" y2="22" />
            </svg>
            <div>
              <h4>SVN</h4>
              <p>{t("settings.svnDepthHelp")}</p>
            </div>
          </div>
          <div className="settings-control-row">
            <span className="settings-control-label">{t("settings.svnDepth")}</span>
            <ThemedSelect
              className="settings-select"
              value={settings.svnDepth}
              options={[
                { value: "infinity", label: t("settings.svnDepthInfinity") },
                { value: "immediates", label: t("settings.svnDepthImmediates") },
                { value: "files", label: t("settings.svnDepthFiles") },
                { value: "empty", label: t("settings.svnDepthEmpty") },
              ]}
              onChange={(value) =>
                onUpdateSettings({ svnDepth: value as "infinity" | "immediates" | "files" | "empty" })
              }
              ariaLabel={t("settings.svnDepth")}
            />
          </div>
        </section>
      </div>

      <div className="modal-actions">
        <Button variant="default" type="button" onClick={onClose}>
          {t("settings.done")}
        </Button>
      </div>
    </Modal>
  );
}
