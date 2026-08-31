import { useAuth } from "@/hooks/useAuth.js";
import { useHeartbeat } from "@/hooks/useHeartbeat.js";
import { Logo } from "@/components/Logo/Logo.jsx";

function StatusChip({ label, item }) {
  const online = Boolean(item?.online);
  const title = online
    ? `${label} ออนไลน์${item.lastSeenAt ? ` · ${item.lastSeenAt}` : ""}`
    : `${label} ออฟไลน์`;

  return (
    <div className={"status-chip" + (online ? " is-online" : " is-offline")} title={title}>
      <span className={"live-dot" + (online ? " is-online" : " is-offline")} aria-hidden="true" />
      {label}
    </div>
  );
}

export function Navbar() {
  const { user, logout } = useAuth();
  const heartbeat = useHeartbeat();

  return (
    <header className="app-header">
      <div className="header-left">
        <div className="status-chip-group">
          <StatusChip label="AMR" item={heartbeat.amr} />
          <StatusChip label="IoT" item={heartbeat.iot} />
          <StatusChip label="Database" item={heartbeat.database} />
        </div>
      </div>
      <div className="header-brand">
        <Logo variant="home" />
        <div className="header-title">MARCO</div>
      </div>
      <div className="header-right">
        <span className="user-chip">{user?.username}</span>
        <button className="btn btn-ghost" type="button" onClick={logout}>
          ออกจากระบบ
        </button>
      </div>
    </header>
  );
}
