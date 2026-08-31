import { NavLink } from "react-router-dom";
import { ROUTES } from "@/constants/config.js";

export function Sidebar() {
  return (
    <nav className="app-nav" aria-label="เมนูหลัก">
      <div className="nav-label">การทำงาน</div>
      <NavLink to={ROUTES.tasks} className={({ isActive }) => "nav-btn" + (isActive ? " active" : "")}>
        <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="8" height="6" rx="1.5" />
          <rect x="13" y="4" width="8" height="6" rx="1.5" />
          <rect x="3" y="14" width="18" height="6" rx="1.5" />
        </svg>
        <div>
          <strong>Order Create Task</strong>
          <span>สร้างและรันออเดอร์ AGV</span>
        </div>
      </NavLink>
      <NavLink to={ROUTES.iot} className={({ isActive }) => "nav-btn" + (isActive ? " active" : "")}>
        <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 5V3M12 21v-2M5 12H3M21 12h-2M7 7L5.5 5.5M18.5 18.5L17 17M17 7l1.5-1.5M7 17l-1.5 1.5" />
        </svg>
        <div>
          <strong>ข้อมูล IoT</strong>
          <span>เพิ่มอุปกรณ์ IP / Port</span>
        </div>
      </NavLink>
    </nav>
  );
}
