import { getPool } from "../../db/mysql.js";
import { env } from "../../config/env.js";
import { checkReachable as checkRcs } from "../rcs/rcs.service.js";
import { getNumberSetting } from "../settings/settings.service.js";
import { createSingleFlight } from "../../store/asyncGate.js";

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

function mapRow(row, now = Date.now(), timeoutMs = 8000) {
  const lastSeen = toDate(row?.last_seen_at);
  const ageMs = lastSeen ? Math.max(0, now - lastSeen.getTime()) : null;
  const online = ageMs != null && ageMs <= timeoutMs;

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
    timeoutMs,
  };
}

function emptyStatus(source, now = Date.now(), timeoutMs = 8000) {
  return mapRow({ source, status: "unknown", last_seen_at: null }, now, timeoutMs);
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

  const timeoutMs = await getNumberSetting("heartbeat_timeout_ms", 8000);
  return mapRow(rows[0], Date.now(), timeoutMs);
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
    timeoutMs: extra.timeoutMs ?? 8000,
  };
}

const listStatusOnce = createSingleFlight();

export function listStatus() {
  return listStatusOnce(() => readStatus());
}

async function readStatus() {
  const now = Date.now();
  const timeoutMs = await getNumberSetting("heartbeat_timeout_ms", 8000).catch(() => 8000);
  let consoles = HEARTBEAT_SOURCES.map((source) => emptyStatus(source, now, timeoutMs));
  let database = databaseStatus(false, { message: "เชื่อมต่อฐานข้อมูลไม่ได้", timeoutMs });
  let rcs = {
    source: "rcs",
    online: false,
    status: "unknown",
    host: "",
    message: "",
    lastSeenAt: null,
    ageMs: null,
  };

  const dbTask = (async () => {
    const db = await getPool();
    const started = Date.now();
    const [rows] = await db.query(
      `SELECT source, status, host, pid, version, message, last_seen_at
       FROM amr_console_heartbeat`
    );
    const checked = Date.now();
    const bySource = new Map(rows.map((row) => [row.source, mapRow(row, checked, timeoutMs)]));
    return {
      consoles: HEARTBEAT_SOURCES.map((source) => bySource.get(source) || emptyStatus(source, checked, timeoutMs)),
      database: databaseStatus(true, {
        lastSeenAt: new Date(checked).toISOString(),
        ageMs: Math.max(0, checked - started),
        timeoutMs,
      }),
    };
  })().catch((err) => ({
    consoles,
    database: databaseStatus(false, { message: err.message || "เชื่อมต่อฐานข้อมูลไม่ได้", timeoutMs }),
  }));

  const [dbResult, rcsResult] = await Promise.all([dbTask, checkRcs()]);
  consoles = dbResult.consoles;
  database = dbResult.database;
  rcs = rcsResult;

  return {
    timeoutMs,
    consoles,
    database,
    rcs,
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

  const timeoutMs = await getNumberSetting("heartbeat_timeout_ms", 8000);
  return rows[0] ? mapRow(rows[0], Date.now(), timeoutMs) : emptyStatus(id, Date.now(), timeoutMs);
}
