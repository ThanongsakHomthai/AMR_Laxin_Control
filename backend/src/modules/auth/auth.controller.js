import * as authService from "./auth.service.js";

export async function login(req, res, next) {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      res.status(400).json({ error: "กรอกชื่อผู้ใช้และรหัสผ่าน" });
      return;
    }
    const result = await authService.login(String(username).trim(), String(password));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export function me(req, res) {
  const username = String(req.user?.username || "").trim();
  const role = req.user?.role || (username === "user" ? "user" : "admin");
  res.json({ user: { username, role } });
}
