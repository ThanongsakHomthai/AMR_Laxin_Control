import { usePrefs } from "@/hooks/usePrefs.js";

export function MonitorRunLockOverlay() {
  const { t } = usePrefs();

  return (
    <div className="monitor-run-lock" role="alertdialog" aria-modal="true" aria-labelledby="monitor-run-lock-title">
      <div className="monitor-run-lock-scrim" aria-hidden="true" />
      <div className="monitor-run-lock-card">
        <div className="monitor-run-lock-icon" aria-hidden="true">
          <span className="monitor-run-lock-pulse" />
        </div>
        <p className="monitor-run-lock-kicker">{t("runLock.kicker")}</p>
        <h2 id="monitor-run-lock-title" className="monitor-run-lock-title">
          {t("runLock.title")}
        </h2>
        <p className="monitor-run-lock-lead">{t("runLock.lead")}</p>
        <p className="monitor-run-lock-hint">{t("runLock.hint")}</p>
      </div>
    </div>
  );
}
