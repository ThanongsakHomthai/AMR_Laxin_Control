import { Outlet, useLocation } from "react-router-dom";
import { Navbar } from "@/components/Navbar/Navbar.jsx";
import { Sidebar } from "@/components/Sidebar/Sidebar.jsx";
import { ROUTES } from "@/constants/config.js";
import { usePrefs } from "@/hooks/usePrefs.js";

export function MainLayout() {
  const { pathname } = useLocation();
  const { t } = usePrefs();
  const isOrderCreate =
    pathname.startsWith(ROUTES.tasks) ||
    pathname === ROUTES.autoCondition ||
    pathname === ROUTES.monitor;

  return (
    <div className="app-shell">
      <Navbar />
      <div className="app-body">
        <Sidebar />
        <main className={"app-main" + (isOrderCreate ? " order-create-view" : "")}>
          <Outlet />
          {isOrderCreate ? (
            <div className="size-watermark" aria-hidden="true">
              <span>{t("layout.size")}</span>
            </div>
          ) : null}
        </main>
      </div>
    </div>
  );
}
