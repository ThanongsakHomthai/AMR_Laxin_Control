import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { getAppSettingsMap } from "../settings/settings.service.js";

const VIEWER_USER = "user";

function unauthorized() {
  const error = new Error("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
  error.status = 401;
  return error;
}

function resolveAccount(username, adminUser) {
  const name = String(username || "").trim();
  if (!name) return null;
  if (name === adminUser) return { username: name, role: "admin" };
  if (name === VIEWER_USER) return { username: name, role: "user" };
  return null;
}

export async function login(username, password) {
  const settings = await getAppSettingsMap().catch(() => ({}));
  const adminUser = String(settings.demo_user || "admin").trim() || "admin";
  const demoPassword = String(settings.demo_password || "aitech");
  const expiresIn = String(settings.jwt_expires_in || "12h").trim() || "12h";

  const account = resolveAccount(username, adminUser);
  if (!account || String(password ?? "") !== demoPassword) {
    throw unauthorized();
  }

  const token = jwt.sign({ username: account.username, role: account.role }, env.jwtSecret, { expiresIn });
  return { token, user: account };
}
