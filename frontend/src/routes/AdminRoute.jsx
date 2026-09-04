import { Navigate, Outlet } from "react-router-dom";
import { ROUTES } from "@/constants/config.js";
import { useAuth } from "@/hooks/useAuth.js";
import { isAdmin } from "@/utils/role.js";

export function AdminRoute() {
  const { user } = useAuth();
  if (!isAdmin(user)) return <Navigate to={ROUTES.monitor} replace />;
  return <Outlet />;
}
