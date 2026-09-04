import { Navigate, Route, Routes } from "react-router-dom";
import { AuthLayout } from "@/layouts/AuthLayout.jsx";
import { MainLayout } from "@/layouts/MainLayout.jsx";
import { Iot } from "@/pages/Iot/Iot.jsx";
import { Logs } from "@/pages/Logs/Logs.jsx";
import { Login } from "@/pages/Login/Login.jsx";
import { Monitor } from "@/pages/Monitor/Monitor.jsx";
import { Settings } from "@/pages/Settings/Settings.jsx";
import { AutoCondition } from "@/pages/Tasks/AutoCondition.jsx";
import { TaskEditor } from "@/pages/Tasks/TaskEditor.jsx";
import { TaskList } from "@/pages/Tasks/TaskList.jsx";
import { AdminRoute } from "@/routes/AdminRoute.jsx";
import { ProtectedRoute } from "@/routes/ProtectedRoute.jsx";
import { ROUTES } from "@/constants/config.js";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route path={ROUTES.login} element={<Login />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route element={<MainLayout />}>
          <Route path={ROUTES.monitor} element={<Monitor />} />
          <Route element={<AdminRoute />}>
            <Route path={ROUTES.tasks} element={<TaskList />} />
            <Route path={ROUTES.autoCondition} element={<AutoCondition />} />
            <Route path={`${ROUTES.tasks}/:id`} element={<TaskEditor />} />
            <Route path={ROUTES.iot} element={<Iot />} />
            <Route path={ROUTES.logs} element={<Logs />} />
            <Route path={ROUTES.settings} element={<Settings />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to={ROUTES.monitor} replace />} />
    </Routes>
  );
}
