import { Navigate, Outlet } from "react-router-dom";
import { Loading } from "@/components/Loading/Loading.jsx";
import { ROUTES } from "@/constants/config.js";
import { useAuth } from "@/hooks/useAuth.js";

export function ProtectedRoute() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={ROUTES.login} replace />;
  return <Outlet />;
}
