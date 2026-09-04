import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "@/context/AuthContext.jsx";
import { PrefsProvider } from "@/context/PrefsContext.jsx";
import { SiteProvider } from "@/context/SiteContext.jsx";
import { AppRoutes } from "@/routes/AppRoutes.jsx";

export function App() {
  return (
    <PrefsProvider>
      <SiteProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </SiteProvider>
    </PrefsProvider>
  );
}
