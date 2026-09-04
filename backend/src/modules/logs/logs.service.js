import { getPool } from "../../db/mysql.js";

const ORDER_TABLE = "con_amr_order_history";
const BATTERY_TABLE = "amr_battery_log";

function parsePage(query = {}) {
  const limit = Math.min(200, Math.max(1, Math.round(Number(query.limit) || 50)));
  const offset = Math.max(0, Math.round(Number(query.offset) || 0));
  return { limit, offset };
}

function toIso(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

async function tableReady(db, name) {
  const [rows] = await db.query(
    `SELECT 1 AS ok
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name = ?
     LIMIT 1`,
    [name]
  );
  return Boolean(rows[0]);
}

function mapOrderRow(row) {
  return {
    id: Number(row.id) || 0,
    orderId: Number(row.order_id) || 0,
    seq: Number(row.seq) || 0,
    kind: String(row.object_kind || "").trim(),
    name: String(row.object_name || "").trim(),
    status: String(row.status || "").trim(),
    startedAt: toIso(row.started_at),
    completedAt: toIso(row.completed_at),
    createdAt: toIso(row.created_at),
    windowName: String(row.window_name || "").trim(),
    source: String(row.source || "").trim(),
  };
}

function mapBatteryRow(row) {
  return {
    id: Number(row.id) || 0,
    amrId: String(row.amr_id || "").trim(),
    amrName: String(row.amr_name || "").trim(),
    battery: Number(row.battery_percentile),
    loggedAt: toIso(row.logged_at),
  };
}

export async function listOrderLogs(query = {}) {
  const db = await getPool();
  if (!(await tableReady(db, ORDER_TABLE))) {
    return { windows: [], window: "", items: [], total: 0, limit: 50, offset: 0 };
  }

  const { limit, offset } = parsePage(query);
  const [windowRows] = await db.query(
    `SELECT window_name AS name, COUNT(*) AS count
     FROM \`${ORDER_TABLE}\`
     GROUP BY window_name
     ORDER BY window_name ASC`
  );
  const windows = (windowRows || []).map((row) => ({
    name: String(row.name || "").trim() || "(ไม่มีชื่อ)",
    count: Number(row.count) || 0,
    raw: String(row.name || "").trim(),
  }));

  const requested = String(query.window || query.window_name || "").trim();
  const window = windows.some((item) => item.raw === requested)
    ? requested
    : windows[0]?.raw ?? "";

  if (!windows.length) {
    return { windows, window: "", items: [], total: 0, limit, offset };
  }

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM \`${ORDER_TABLE}\` WHERE window_name = ?`,
    [window]
  );
  const total = Number(countRows[0]?.total) || 0;
  const [rows] = await db.query(
    `SELECT id, order_id, seq, object_kind, object_name, status, started_at, completed_at, created_at, window_name, source
     FROM \`${ORDER_TABLE}\`
     WHERE window_name = ?
     ORDER BY id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    [window]
  );

  return {
    windows: windows.map(({ name, count, raw }) => ({ name: raw || name, count })),
    window,
    items: (rows || []).map(mapOrderRow),
    total,
    limit,
    offset,
  };
}

export async function listBatteryLogs(query = {}) {
  const db = await getPool();
  if (!(await tableReady(db, BATTERY_TABLE))) {
    return { items: [], total: 0, limit: 50, offset: 0 };
  }

  const { limit, offset } = parsePage(query);
  const amrId = String(query.amrId || query.amr_id || "").trim();
  const where = amrId ? "WHERE amr_id = ?" : "";
  const params = amrId ? [amrId] : [];

  const [countRows] = await db.query(`SELECT COUNT(*) AS total FROM \`${BATTERY_TABLE}\` ${where}`, params);
  const total = Number(countRows[0]?.total) || 0;
  const [rows] = await db.query(
    `SELECT id, amr_id, amr_name, battery_percentile, logged_at
     FROM \`${BATTERY_TABLE}\`
     ${where}
     ORDER BY logged_at DESC, id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params
  );

  return {
    items: (rows || []).map(mapBatteryRow),
    total,
    limit,
    offset,
  };
}
