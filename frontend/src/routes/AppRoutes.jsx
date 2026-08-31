import { Navigate, Route, Routes } from "react-router-dom";
import { AuthLayout } from "@/layouts/AuthLayout.jsx";
import { MainLayout } from "@/layouts/MainLayout.jsx";
import { Iot } from "@/pages/Iot/Iot.jsx";
import { Login } from "@/pages/Login/Login.jsx";
import { TaskEditor } from "@/pages/Tasks/TaskEditor.jsx";
import { TaskList } from "@/pages/Tasks/TaskList.jsx";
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
          <Route path={ROUTES.tasks} element={<TaskList />} />
          <Route path={`${ROUTES.tasks}/:id`} element={<TaskEditor />} />
          <Route path={ROUTES.iot} element={<Iot />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to={ROUTES.tasks} replace />} />
    </Routes>
  );
}
