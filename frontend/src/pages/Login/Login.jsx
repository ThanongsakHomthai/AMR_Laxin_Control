import { useState } from "react";
import { Navigate } from "react-router-dom";
import { ROUTES } from "@/constants/config.js";
import { useAuth } from "@/hooks/useAuth.js";
import { Logo } from "@/components/Logo/Logo.jsx";

export function Login() {
  const { user, loading, login } = useAuth();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (!loading && user) return <Navigate to={ROUTES.tasks} replace />;

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    setPending(true);
    const form = new FormData(event.currentTarget);
    try {
      await login(form.get("username"), form.get("password"), form.get("remember") === "on");
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-brand">
        <div className="brand-mark">
          <Logo size="lg" variant="login" />
          <div>
            <div className="brand-name">MARCO</div>
            <div className="brand-sub">AGV Control Platform</div>
          </div>
        </div>
        <div className="brand-copy">
          <h1>ควบคุมและโปรแกรม AGV ด้วย Task</h1>
          <p>สร้างโปรแกรมงาน กำหนดจุด Type และ IO แล้วเชื่อมต่ออุปกรณ์ IoT จากหน้าจอเดียว</p>
        </div>
        <div className="brand-meta">
          <span>Task Programming</span>
          <span>IoT Gateway</span>
          <span>v0.2</span>
        </div>
      </section>

      <section className="login-panel">
        <form className="login-card" onSubmit={onSubmit}>
          <h2>เข้าสู่ระบบ</h2>
          <p className="login-lead">กรอกบัญชีผู้ใช้เพื่อเปิดหน้าควบคุม MARCO</p>
          {error ? <p className="login-error show">{error}</p> : null}
          <div className="field">
            <label htmlFor="username">ชื่อผู้ใช้</label>
            <input id="username" name="username" required />
          </div>
          <div className="field">
            <label htmlFor="password">รหัสผ่าน</label>
            <input id="password" name="password" type="password" required />
          </div>
          <label className="field-check">
            <input name="remember" type="checkbox" />
            จดจำฉันไว้ในเครื่องนี้
          </label>
          <button className="btn btn-primary btn-block" type="submit" disabled={pending}>
            {pending ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ"}
          </button>
          <div className="login-hint">
            บัญชีทดลอง: <code>admin</code> / <code>marco</code>
          </div>
        </form>
      </section>
    </main>
  );
}
