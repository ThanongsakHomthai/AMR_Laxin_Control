import { useAuth } from "@/hooks/useAuth.js";
import { useHeartbeat } from "@/hooks/useHeartbeat.js";
import { usePrefs } from "@/hooks/usePrefs.js";
import { useSite } from "@/hooks/useSite.js";
import { Logo } from "@/components/Logo/Logo.jsx";
import { PrefsSwitch } from "@/components/PrefsSwitch/PrefsSwitch.jsx";
import { ToolbarIcon } from "@/components/ToolbarIcon.jsx";
import logoutIcon from "@/assets/icons/log-out.svg";

function StatusChip({ label, item, t }) {
  const online = Boolean(item?.online);
  const title = online
    ? `${t("header.online", { label })}${item.message ? ` · ${item.message}` : item.lastSeenAt ? ` · ${item.lastSeenAt}` : ""}`
    : `${t("header.offline", { label })}${item.message ? ` · ${item.message}` : ""}`;

  return (
    <div className={"status-chip" + (online ? " is-online" : " is-offline")} title={title}>
      <span className={"live-dot" + (online ? " is-online" : " is-offline")} aria-hidden="true" />
      {label}
    </div>
  );
}

export function Navbar() {
  const { user, logout } = useAuth();
  const { siteTitle } = useSite();
  const { t } = usePrefs();
  const heartbeat = useHeartbeat();

  return (
    <header className="app-header">
      <div className="header-left">
        <div className="status-chip-group">
          <StatusChip label="AMR" item={heartbeat.amr} t={t} />
          <StatusChip label="IoT" item={heartbeat.iot} t={t} />
          <StatusChip label="Database" item={heartbeat.database} t={t} />
          <StatusChip label="RCS" item={heartbeat.rcs} t={t} />
        </div>
      </div>
      <div className="header-brand">
        <Logo variant="home" />
        <div className="header-title">{siteTitle}</div>
      </div>
      <div className="header-right">
        <PrefsSwitch />
        <span className="user-chip">{user?.username}</span>
        <button
          className="btn btn-ghost header-logout"
          type="button"
          onClick={logout}
          aria-label={t("header.logout")}
        >
          <ToolbarIcon src={logoutIcon} />
          <span className="header-logout-tip">{t("header.logout")}</span>
        </button>
      </div>
    </header>
  );
}
