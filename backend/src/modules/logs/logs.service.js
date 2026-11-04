import { getPool, tableExists } from "../../db/mysql.js";

const ORDER_TABLE = "con_amr_console_logs_history";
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

function mapOrderRow(row) {
  return {
    id: Number(row.id) || 0,
    createdAt: toIso(row.created_at),
    windowKey: String(row.window_key || "").trim(),
    windowName: String(row.window_name || "").trim(),
    amrId: String(row.amr_id || "").trim(),
    kind: String(row.kind || "").trim(),
    source: String(row.source || "").trim(),
    message: String(row.message || ""),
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
  if (!(await tableExists(db, ORDER_TABLE))) {
    return { windows: [], window: "", items: [], total: 0, limit: 50, offset: 0 };
  }

  const { limit, offset } = parsePage(query);
  const [windowRows] = await db.query(
    `SELECT window_key AS name,
            COUNT(*) AS count,
            SUBSTRING_INDEX(GROUP_CONCAT(window_name ORDER BY id DESC SEPARATOR '\x1f'), '\x1f', 1) AS window_name
     FROM \`${ORDER_TABLE}\`
     GROUP BY window_key
     ORDER BY window_key ASC`
  );
  const windows = (windowRows || []).map((row) => ({
    name: String(row.name || "").trim() || "(ไม่มีชื่อ)",
    windowName: String(row.window_name || "").trim(),
    count: Number(row.count) || 0,
    raw: String(row.name || "").trim(),
  }));

  const requested = String(query.window || query.window_name || "").trim();
  const window = windows.some((item) => item.raw === requested)
    ? requested
    : windows.find((item) => item.raw)?.raw ?? windows[0]?.raw ?? "";

  if (!windows.length) {
    return { windows, window: "", items: [], total: 0, limit, offset };
  }

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM \`${ORDER_TABLE}\` WHERE window_key = ?`,
    [window]
  );
  const total = Number(countRows[0]?.total) || 0;
  const [rows] = await db.query(
    `SELECT id, window_key, window_name, amr_id, kind, source, message, created_at
     FROM \`${ORDER_TABLE}\`
     WHERE window_key = ?
     ORDER BY id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    [window]
  );

  return {
    windows: windows.map(({ count, raw, windowName }) => ({
      name: raw,
      count,
      windowName: windowName && windowName !== raw ? windowName : "",
    })),
    window,
    items: (rows || []).map(mapOrderRow),
    total,
    limit,
    offset,
  };
}

export async function listBatteryLogs(query = {}) {
  const db = await getPool();
  if (!(await tableExists(db, BATTERY_TABLE))) {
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

const CSV_CHUNK = 2000;

const CSV_LABELS = {
  th: {
    created: "เวลาสร้าง",
    kind: "ประเภท",
    source: "แหล่ง",
    window: "Window",
    windowName: "ชื่อ window",
    message: "ข้อความ",
    time: "เวลา",
    amr: "AMR",
    vehicle: "ชื่อรถ",
    battery: "แบตเตอรี่",
  },
  en: {
    created: "Created",
    kind: "Type",
    source: "Source",
    window: "Window",
    windowName: "Window name",
    message: "Message",
    time: "Time",
    amr: "AMR",
    vehicle: "Vehicle",
    battery: "Battery",
  },
};

function csvLang(query) {
  return String(query?.lang || "").toLowerCase() === "en" ? "en" : "th";
}

function csvCell(value) {
  const text = value == null ? "" : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvLine(cells) {
  return `${cells.map(csvCell).join(",")}\r\n`;
}

function csvStamp(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${pad(date.getFullYear() % 100)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function fileStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function safeFilePart(value) {
  const text = String(value || "").trim().replace(/[^\w\-ก-๙.]+/g, "_").replace(/_+/g, "_");
  return text.slice(0, 60) || "window";
}

function beginCsv(res, filename) {
  const ascii = filename.replace(/[^\w.\-]+/g, "_");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.write("\uFEFF");
}

export async function writeOrderCsv(res, query = {}) {
  const labels = CSV_LABELS[csvLang(query)];
  const db = await getPool();
  const requested = String(query.window || query.window_name || "").trim();
  beginCsv(res, `monitor-order-${safeFilePart(requested)}-${fileStamp()}.csv`);
  res.write(
    csvLine([
      labels.created,
      labels.window,
      labels.windowName,
      labels.amr,
      labels.kind,
      labels.source,
      labels.message,
    ])
  );
  if (!(await tableExists(db, ORDER_TABLE))) return;

  let cursor = null;
  for (;;) {
    const params = cursor == null ? [requested] : [requested, cursor];
    const idClause = cursor == null ? "" : " AND id < ?";
    const [rows] = await db.query(
      `SELECT id, window_key, window_name, amr_id, kind, source, message, created_at
       FROM \`${ORDER_TABLE}\`
       WHERE window_key = ?${idClause}
       ORDER BY id DESC
       LIMIT ${CSV_CHUNK}`,
      params
    );
    if (!rows?.length) break;
    for (const row of rows) {
      res.write(
        csvLine([
          csvStamp(row.created_at),
          row.window_key || "",
          row.window_name || "",
          row.amr_id || "",
          row.kind || "",
          row.source || "",
          row.message || "",
        ])
      );
    }
    cursor = Number(rows[rows.length - 1].id);
    if (!Number.isFinite(cursor) || rows.length < CSV_CHUNK) break;
  }
}

export async function writeBatteryCsv(res, query = {}) {
  const labels = CSV_LABELS[csvLang(query)];
  const db = await getPool();
  beginCsv(res, `monitor-battery-${fileStamp()}.csv`);
  res.write(csvLine([labels.time, labels.amr, labels.vehicle, labels.battery]));
  if (!(await tableExists(db, BATTERY_TABLE))) return;

  let cursor = null;
  for (;;) {
    const params = cursor == null ? [] : [cursor];
    const idClause = cursor == null ? "" : "WHERE id < ?";
    const [rows] = await db.query(
      `SELECT id, amr_id, amr_name, battery_percentile, logged_at
       FROM \`${BATTERY_TABLE}\`
       ${idClause}
       ORDER BY id DESC
       LIMIT ${CSV_CHUNK}`,
      params
    );
    if (!rows?.length) break;
    for (const row of rows) {
      const battery = Number(row.battery_percentile);
      res.write(
        csvLine([
          csvStamp(row.logged_at),
          row.amr_id || "",
          row.amr_name || "",
          Number.isFinite(battery) ? battery.toFixed(1) : "",
        ])
      );
    }
    cursor = Number(rows[rows.length - 1].id);
    if (!Number.isFinite(cursor) || rows.length < CSV_CHUNK) break;
  }
}
