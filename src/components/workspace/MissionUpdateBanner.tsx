import type { Translator } from "../../lib/i18n";

interface MissionUpdateBannerProps {
  details: string | null;
  t: Translator;
  onUpdate: () => void;
}

export function MissionUpdateBanner({ details, t, onUpdate }: MissionUpdateBannerProps) {
  return (
    <section className="mission-update-banner" role="status">
      <span className="mission-update-icon" aria-hidden="true">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 21h14" />
        </svg>
      </span>
      <div className="mission-update-copy">
        <strong>{t("notification.remoteUpdateAvailable")}</strong>
        <span>{details || t("mission.remoteHint")}</span>
      </div>
      <button type="button" className="mission-update-action" onClick={onUpdate}>
        {t("notification.updateNow")}
      </button>
    </section>
  );
}
