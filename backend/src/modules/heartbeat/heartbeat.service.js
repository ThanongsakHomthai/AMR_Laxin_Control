import { getPool } from "../../db/mysql.js";
import { env } from "../../config/env.js";

export const HEARTBEAT_SOURCES = ["amr", "iot"];

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

export function normalizeSource(value) {
  const source = String(value ?? "")
    .trim()
    .toLowerCase();
  return HEARTBEAT_SOURCES.includes(source) ? source : "";
}

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function mapRow(row, now = Date.now()) {
  const lastSeen = toDate(row?.last_seen_at);
  const ageMs = lastSeen ? Math.max(0, now - lastSeen.getTime()) : null;
  const online = ageMs != null && ageMs <= env.heartbeatTimeoutMs;

  return {
    source: row?.source ?? "",
    online,
    status: row?.status || "unknown",
    host: row?.host || "",
    pid: row?.pid ?? null,
    version: row?.version || "",
    message: row?.message || "",
    lastSeenAt: lastSeen ? lastSeen.toISOString() : null,
    ageMs,
    timeoutMs: env.heartbeatTimeoutMs,
  };
}

function emptyStatus(source, now = Date.now()) {
  return mapRow({ source, status: "unknown", last_seen_at: null }, now);
}

export async function ping(source, body = {}) {
  const id = normalizeSource(source);
  if (!id) {
    throw badRequest("source ต้องเป็น amr หรือ iot");
  }

  const status = String(body.status ?? "ok").trim().slice(0, 32) || "ok";
  const host = String(body.host ?? body.hostname ?? "").trim().slice(0, 255);
  const version = String(body.version ?? "").trim().slice(0, 64);
  const message = String(body.message ?? "").trim().slice(0, 500);
  const pidRaw = body.pid;
  const pid =
    pidRaw == null || pidRaw === ""
      ? null
      : Number.isFinite(Number(pidRaw))
        ? Math.trunc(Number(pidRaw))
        : null;

  const db = await getPool();
  await db.query(
    `INSERT INTO amr_console_heartbeat
       (source, status, host, pid, version, message, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE
       status = VALUES(status),
       host = VALUES(host),
       pid = VALUES(pid),
       version = VALUES(version),
       message = VALUES(message),
       last_seen_at = NOW()`,
    [id, status, host, pid, version, message]
  );

  const [rows] = await db.query(
    `SELECT source, status, host, pid, version, message, last_seen_at
     FROM amr_console_heartbeat
     WHERE source = ?
     LIMIT 1`,
    [id]
  );

  return mapRow(rows[0]);
}

function databaseStatus(online, extra = {}) {
  return {
    source: "database",
    online,
    status: online ? "ok" : "error",
    host: env.db.host,
    name: env.db.database,
    lastSeenAt: extra.lastSeenAt ?? null,
    ageMs: extra.ageMs ?? null,
    message: extra.message || "",
    timeoutMs: env.heartbeatTimeoutMs,
  };
}

export async function listStatus() {
  const now = Date.now();
  let consoles = HEARTBEAT_SOURCES.map((source) => emptyStatus(source, now));
  let database = databaseStatus(false, { message: "เชื่อมต่อฐานข้อมูลไม่ได้" });

  try {
    const db = await getPool();
    const started = Date.now();
    await db.query("SELECT 1");
    const [rows] = await db.query(
      `SELECT source, status, host, pid, version, message, last_seen_at
       FROM amr_console_heartbeat`
    );
    const checked = Date.now();
    const bySource = new Map(rows.map((row) => [row.source, mapRow(row, checked)]));
    consoles = HEARTBEAT_SOURCES.map((source) => bySource.get(source) || emptyStatus(source, checked));
    database = databaseStatus(true, {
      lastSeenAt: new Date(checked).toISOString(),
      ageMs: Math.max(0, checked - started),
    });
  } catch (err) {
    database = databaseStatus(false, { message: err.message || "เชื่อมต่อฐานข้อมูลไม่ได้" });
  }

  return {
    timeoutMs: env.heartbeatTimeoutMs,
    consoles,
    database,
  };
}

export async function getStatus(source) {
  const id = normalizeSource(source);
  if (!id) {
    throw badRequest("source ต้องเป็น amr หรือ iot");
  }

  const db = await getPool();
  const [rows] = await db.query(
    `SELECT source, status, host, pid, version, message, last_seen_at
     FROM amr_console_heartbeat
     WHERE source = ?
     LIMIT 1`,
    [id]
  );

  return rows[0] ? mapRow(rows[0]) : emptyStatus(id);
}
