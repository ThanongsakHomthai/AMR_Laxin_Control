import { Logo } from "@/components/Logo/Logo.jsx";
import { usePrefs } from "@/hooks/usePrefs.js";
import { useSite } from "@/hooks/useSite.js";

export function Loading() {
  const { siteTitle } = useSite();
  const { t } = usePrefs();

  return (
    <div className="app-loading" role="status" aria-live="polite" aria-label={t("loading.label")}>
      <div className="app-loading-fx" aria-hidden="true">
        <span className="app-loading-grid" />
        <span className="app-loading-glow" />
        <span className="app-loading-scan" />
      </div>

      <div className="app-loading-stage">
        <div className="app-loading-hud" aria-hidden="true">
          <span className="app-loading-ring is-outer" />
          <span className="app-loading-ring is-ticks" />
          <span className="app-loading-ring is-dashed" />
          <span className="app-loading-ring is-core" />
          <span className="app-loading-radar" />
          <span className="app-loading-orbit is-a">
            <i />
          </span>
          <span className="app-loading-orbit is-b">
            <i />
          </span>
        </div>
        <Logo variant="home" />
      </div>

      <div className="app-loading-copy">
        <div className="app-loading-title">{siteTitle}</div>
        <div className="app-loading-status">
          {t("loading.status")}
          <span className="app-loading-dots" />
        </div>
        <div className="app-loading-track">
          <span className="app-loading-bar" />
        </div>
        <div className="app-loading-meta">
          <span>AUTH</span>
          <span>CORE</span>
          <span>LINK</span>
        </div>
      </div>
    </div>
  );
}
