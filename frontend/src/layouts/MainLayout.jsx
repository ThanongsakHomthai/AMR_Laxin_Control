import { Outlet, useLocation } from "react-router-dom";
import { Navbar } from "@/components/Navbar/Navbar.jsx";
import { Sidebar } from "@/components/Sidebar/Sidebar.jsx";
import { ROUTES } from "@/constants/config.js";

export function MainLayout() {
  const { pathname } = useLocation();
  const isOrderCreate = pathname.startsWith(ROUTES.tasks);

  return (
    <div className="app-shell">
      <Navbar />
      <div className="app-body">
        <Sidebar />
        <main className={"app-main" + (isOrderCreate ? " order-create-view" : "")}>
          <Outlet />
          {isOrderCreate ? (
            <div className="size-watermark" aria-hidden="true">
              <span>size ไม่รองรับ</span>
            </div>
          ) : null}
        </main>
      </div>
    </div>
  );
}
