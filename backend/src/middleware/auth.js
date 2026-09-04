import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token) {
    res.status(401).json({ error: "กรุณาเข้าสู่ระบบ" });
    return;
  }

  try {
    req.user = jwt.verify(token, env.jwtSecret);
    next();
  } catch {
    res.status(401).json({ error: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" });
  }
}

export function requireAdmin(req, res, next) {
  const username = String(req.user?.username || "").trim();
  const role = req.user?.role || (username === "user" ? "user" : "admin");
  if (role !== "admin") {
    res.status(403).json({ error: "ไม่มีสิทธิ์เข้าถึง" });
    return;
  }
  next();
}
