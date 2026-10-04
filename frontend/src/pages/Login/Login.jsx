import { useState } from "react";
import { Navigate } from "react-router-dom";
import { APP_VERSION, ROUTES } from "@/constants/config.js";
import { useAuth } from "@/hooks/useAuth.js";
import { useSite } from "@/hooks/useSite.js";
import { Logo } from "@/components/Logo/Logo.jsx";
import { Loading } from "@/components/Loading/Loading.jsx";
import { PrefsSwitch } from "@/components/PrefsSwitch/PrefsSwitch.jsx";
import { usePrefs } from "@/hooks/usePrefs.js";

const POST_LOGIN_LOADING_MS = 3000;

export function Login() {
  const { user, loading, login } = useAuth();
  const { siteTitle } = useSite();
  const { t } = usePrefs();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [splash, setSplash] = useState(false);

  if (splash) return <Loading />;
  if (!loading && user) return <Navigate to={ROUTES.monitor} replace />;

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    setPending(true);
    const form = new FormData(event.currentTarget);
    try {
      await login(form.get("username"), form.get("password"), form.get("remember") === "on");
      setSplash(true);
      await new Promise((resolve) => setTimeout(resolve, POST_LOGIN_LOADING_MS));
      setSplash(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-page">
      <PrefsSwitch floating />
      <section className="login-brand">
        <div className="brand-mark">
          <Logo size="lg" variant="login" />
          <div>
            <div className="brand-name">{siteTitle}</div>
            <div className="brand-sub">AGV Control Platform</div>
          </div>
        </div>
        <div className="brand-copy">
          <h1>{t("login.title")}</h1>
          <p>{t("login.copy")}</p>
        </div>
        <div className="brand-meta">
          <span>Task Programming</span>
          <span>IoT Gateway</span>
          <span>v{APP_VERSION}</span>
        </div>
      </section>

      <section className="login-panel">
        <form className="login-card" onSubmit={onSubmit}>
          <h2>{t("login.heading")}</h2>
          <p className="login-lead ui-hint">{t("login.lead", { title: siteTitle })}</p>
          {error ? <p className="login-error show">{error}</p> : null}
          <div className="field">
            <label htmlFor="username">{t("login.user")}</label>
            <input id="username" name="username" required />
          </div>
          <div className="field">
            <label htmlFor="password">{t("login.pass")}</label>
            <input id="password" name="password" type="password" required />
          </div>
          <label className="field-check">
            <input name="remember" type="checkbox" />
            {t("login.remember")}
          </label>
          <button className="btn btn-primary btn-block" type="submit" disabled={pending}>
            {pending ? t("login.pending") : t("login.submit")}
          </button>
          <div className="login-hint">{t("login.hint")}</div>
        </form>
      </section>
    </main>
  );
}
