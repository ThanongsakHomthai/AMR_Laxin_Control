import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { ROUTES } from "@/constants/config.js";
import { useAuth } from "@/hooks/useAuth.js";
import { usePrefs } from "@/hooks/usePrefs.js";
import { isAdmin } from "@/utils/role.js";

export function Sidebar() {
  const { pathname } = useLocation();
  const { t } = usePrefs();
  const { user } = useAuth();
  const admin = isAdmin(user);
  const semiActive = pathname === ROUTES.tasks || /^\/tasks\/[^/]+$/.test(pathname);
  const orderActive = semiActive || pathname === ROUTES.autoCondition;
  const [orderOpen, setOrderOpen] = useState(false);
  const orderRef = useRef(null);

  useEffect(() => {
    if (!orderOpen) return undefined;
    function onPointerDown(event) {
      if (!orderRef.current?.contains(event.target)) setOrderOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [orderOpen]);

  return (
    <nav className="app-nav" aria-label={t("nav.main")}>
      <div className="nav-label">{t("nav.work")}</div>
      <NavLink to={ROUTES.monitor} className={({ isActive }) => "nav-btn" + (isActive ? " active" : "")}>
        <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="14" rx="2" />
          <path d="M8 21h8M12 18v3" />
          <circle cx="8" cy="10" r="1.2" />
          <circle cx="12" cy="10" r="1.2" />
          <circle cx="16" cy="10" r="1.2" />
        </svg>
        <div>
          <strong>{t("nav.monitor")}</strong>
          <span>{t("nav.monitorDesc")}</span>
        </div>
      </NavLink>
      {admin ? (
        <>
          <div className={"nav-group" + (orderOpen ? " is-open" : "")} ref={orderRef}>
            <button
              className={"nav-btn nav-group-head" + (orderActive ? " active" : "")}
              type="button"
              aria-expanded={orderOpen}
              onClick={() => setOrderOpen((open) => !open)}
            >
              <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="8" height="6" rx="1.5" />
                <rect x="13" y="4" width="8" height="6" rx="1.5" />
                <rect x="3" y="14" width="18" height="6" rx="1.5" />
              </svg>
              <div>
                <strong>{t("nav.order")}</strong>
                <span>{t("nav.orderDesc")}</span>
              </div>
            </button>
            <div className="nav-sub">
              <NavLink
                to={ROUTES.tasks}
                end
                className={() => "nav-sub-link" + (semiActive ? " active" : "")}
                onClick={() => setOrderOpen(false)}
              >
                {t("nav.semi")}
              </NavLink>
              <NavLink
                to={ROUTES.autoCondition}
                className={({ isActive }) => "nav-sub-link" + (isActive ? " active" : "")}
                onClick={() => setOrderOpen(false)}
              >
                {t("nav.auto")}
              </NavLink>
            </div>
          </div>
          <NavLink to={ROUTES.iot} className={({ isActive }) => "nav-btn" + (isActive ? " active" : "")}>
            <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 5V3M12 21v-2M5 12H3M21 12h-2M7 7L5.5 5.5M18.5 18.5L17 17M17 7l1.5-1.5M7 17l-1.5 1.5" />
            </svg>
            <div>
              <strong>{t("nav.iot")}</strong>
              <span>{t("nav.iotDesc")}</span>
            </div>
          </NavLink>
          <NavLink to={ROUTES.logs} className={({ isActive }) => "nav-btn" + (isActive ? " active" : "")}>
            <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 6h13M8 12h13M8 18h13" />
              <path d="M3 6h.01M3 12h.01M3 18h.01" />
            </svg>
            <div>
              <strong>{t("nav.logs")}</strong>
              <span>{t("nav.logsDesc")}</span>
            </div>
          </NavLink>
          <NavLink to={ROUTES.settings} className={({ isActive }) => "nav-btn" + (isActive ? " active" : "")}>
            <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1-.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.2a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
            <div>
              <strong>{t("nav.settings")}</strong>
              <span>{t("nav.settingsDesc")}</span>
            </div>
          </NavLink>
        </>
      ) : null}
    </nav>
  );
}
