import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { env } from "../../config/env.js";
import { getPool, tableExists } from "../../db/mysql.js";

const FILE_RE = /^(.+)_(\d{4}-\d{2}-\d{2})\.txt$/i;
const BATTERY_TABLE = "amr_battery_log";
const BATTERY_PREVIEW_ROWS = 5000;

function logRoots() {
  const roots = Array.isArray(env.controlAmrLogsDirs) ? env.controlAmrLogsDirs : [];
  return [...new Set(roots.map((dir) => path.resolve(String(dir || "").trim())).filter(Boolean))];
}

function isInsideRoot(filePath, root) {
  const resolvedFile = path.resolve(filePath);
  const resolvedRoot = path.resolve(root);
  const base = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
  return resolvedFile === resolvedRoot || resolvedFile.startsWith(base);
}

function parseLogFileName(fileName) {
  const match = FILE_RE.exec(String(fileName || "").trim());
  if (!match) return null;
  return {
    name: match[1],
    date: match[2],
    fileName: match[0],
  };
}

async function listTxtFiles(dir) {
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".txt"))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

async function scanLogIndex() {
  const byName = new Map();
  for (const root of logRoots()) {
    const names = await listTxtFiles(root);
    for (const fileName of names) {
      if (fileName.includes("..") || fileName.includes("/") || fileName.includes("\\")) continue;
      const parsed = parseLogFileName(fileName);
      if (!parsed) continue;
      const fullPath = path.join(root, fileName);
      if (!isInsideRoot(fullPath, root)) continue;
      let size = 0;
      let mtimeMs = 0;
      try {
        const stat = await fsp.stat(fullPath);
        if (!stat.isFile()) continue;
        size = Number(stat.size) || 0;
        mtimeMs = Number(stat.mtimeMs) || 0;
      } catch {
        continue;
      }
      let entry = byName.get(parsed.name);
      if (!entry) {
        entry = { name: parsed.name, dates: new Map() };
        byName.set(parsed.name, entry);
      }
      const prev = entry.dates.get(parsed.date);
      if (!prev || mtimeMs >= prev.mtimeMs) {
        entry.dates.set(parsed.date, {
          date: parsed.date,
          fileName,
          path: fullPath,
          size,
          mtimeMs,
        });
      }
    }
  }
  return byName;
}

export async function listFileLogs() {
  const byName = await scanLogIndex();
  const files = [...byName.values()]
    .map((entry) => ({
      name: entry.name,
      dates: [...entry.dates.values()]
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
        .map(({ date, fileName, size }) => ({ date, fileName, size })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));

  return {
    roots: logRoots(),
    files,
  };
}

export async function resolveExportFile(query = {}) {
  const name = String(query.name || query.file || query.stem || "").trim();
  const date = String(query.date || "").trim();
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const err = new Error("name and date (YYYY-MM-DD) are required");
    err.status = 400;
    throw err;
  }

  const byName = await scanLogIndex();
  const hit = byName.get(name)?.dates?.get(date);
  if (!hit?.path) {
    const err = new Error(`log file not found: ${name}_${date}.txt`);
    err.status = 404;
    throw err;
  }

  if (!logRoots().some((root) => isInsideRoot(hit.path, root))) {
    const err = new Error("invalid log path");
    err.status = 400;
    throw err;
  }

  return {
    fileName: hit.fileName,
    path: hit.path,
    size: hit.size,
  };
}

const PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

export async function readFileContent(query = {}) {
  const file = await resolveExportFile(query);
  const stat = await fsp.stat(file.path);
  const size = Number(stat.size) || 0;
  const truncated = size > PREVIEW_MAX_BYTES;
  let content = "";
  if (size > 0) {
    const handle = await fsp.open(file.path, "r");
    try {
      const length = truncated ? PREVIEW_MAX_BYTES : size;
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, 0);
      content = buffer.slice(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  }

  return {
    fileName: file.fileName,
    name: String(query.name || "").trim(),
    date: String(query.date || "").trim(),
    size,
    truncated,
    content,
  };
}

export async function writeFileExport(res, query = {}) {
  const file = await resolveExportFile(query);
  const ascii = file.fileName.replace(/[^\w.\-]+/g, "_");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`
  );
  if (file.size > 0) {
    res.setHeader("Content-Length", String(file.size));
  }
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file.path);
    stream.on("error", reject);
    res.on("finish", resolve);
    res.on("close", resolve);
    stream.pipe(res);
  });
}

function stampLocal(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function dateKey(value) {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function csvCell(value) {
  const text = value == null ? "" : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvLine(cells) {
  return `${cells.map(csvCell).join(",")}\r\n`;
}

function safeFilePart(value) {
  const text = String(value || "").trim().replace(/[^\w\-ก-๙.]+/g, "_").replace(/_+/g, "_");
  return text.slice(0, 60) || "amr";
}

function beginCsv(res, filename) {
  const ascii = filename.replace(/[^\w.\-]+/g, "_");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.write("\uFEFF");
}

function parseBatteryQuery(query = {}) {
  const amrId = String(query.amrId || query.amr_id || query.name || "").trim().slice(0, 32);
  const date = String(query.date || "").trim();
  if (!amrId) {
    const err = new Error("amrId is required");
    err.status = 400;
    throw err;
  }
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const err = new Error("date must be YYYY-MM-DD");
    err.status = 400;
    throw err;
  }
  return { amrId, date };
}

export async function listBatteryLogs() {
  const db = await getPool();
  if (!(await tableExists(db, BATTERY_TABLE))) {
    return { amrs: [] };
  }

  const [rows] = await db.query(
    `SELECT amr_id,
            SUBSTRING_INDEX(GROUP_CONCAT(amr_name ORDER BY id DESC SEPARATOR '\x1f'), '\x1f', 1) AS amr_name,
            DATE_FORMAT(logged_at, '%Y-%m-%d') AS log_date,
            COUNT(*) AS count
     FROM \`${BATTERY_TABLE}\`
     GROUP BY amr_id, DATE_FORMAT(logged_at, '%Y-%m-%d')
     ORDER BY amr_id ASC, log_date DESC`
  );

  const byAmr = new Map();
  for (const row of rows || []) {
    const amrId = String(row.amr_id || "").trim();
    if (!amrId) continue;
    const date = dateKey(row.log_date);
    if (!date) continue;
    let entry = byAmr.get(amrId);
    if (!entry) {
      entry = {
        amrId,
        amrName: String(row.amr_name || "").trim(),
        count: 0,
        dates: [],
      };
      byAmr.set(amrId, entry);
    }
    const count = Number(row.count) || 0;
    entry.count += count;
    if (!entry.amrName && row.amr_name) {
      entry.amrName = String(row.amr_name || "").trim();
    }
    entry.dates.push({ date, count });
  }

  const amrs = [...byAmr.values()].sort((a, b) =>
    a.amrId.localeCompare(b.amrId, undefined, { numeric: true, sensitivity: "base" })
  );
  return { amrs };
}

async function loadBatteryRows(amrId, date) {
  const db = await getPool();
  if (!(await tableExists(db, BATTERY_TABLE))) {
    const err = new Error(`table ${BATTERY_TABLE} not found`);
    err.status = 404;
    throw err;
  }

  const params = [amrId];
  let where = "amr_id = ?";
  if (date) {
    where += " AND DATE(logged_at) = ?";
    params.push(date);
  }

  const [rows] = await db.query(
    `SELECT id, amr_id, amr_name, battery_percentile, logged_at
     FROM \`${BATTERY_TABLE}\`
     WHERE ${where}
     ORDER BY logged_at DESC, id DESC`,
    params
  );
  return rows || [];
}

function formatBatteryText(rows) {
  const lines = ["time\tamr_id\tamr_name\tbattery_%"];
  for (const row of rows) {
    const battery = Number(row.battery_percentile);
    lines.push(
      [
        stampLocal(row.logged_at),
        String(row.amr_id || "").trim(),
        String(row.amr_name || "").trim(),
        Number.isFinite(battery) ? battery.toFixed(1) : "",
      ].join("\t")
    );
  }
  return lines.join("\n");
}

export async function readBatteryContent(query = {}) {
  const { amrId, date } = parseBatteryQuery(query);
  const rows = await loadBatteryRows(amrId, date);
  const truncated = rows.length > BATTERY_PREVIEW_ROWS;
  const previewRows = truncated ? rows.slice(0, BATTERY_PREVIEW_ROWS) : rows;
  const content = formatBatteryText(previewRows);
  const amrName = String(previewRows[0]?.amr_name || rows[0]?.amr_name || "").trim();
  const fileName = date
    ? `battery-${safeFilePart(amrId)}_${date}.csv`
    : `battery-${safeFilePart(amrId)}.csv`;

  return {
    amrId,
    amrName,
    date,
    fileName,
    count: rows.length,
    truncated,
    content,
  };
}

export async function writeBatteryExport(res, query = {}) {
  const { amrId, date } = parseBatteryQuery(query);
  const rows = await loadBatteryRows(amrId, date);
  const fileName = date
    ? `battery-${safeFilePart(amrId)}_${date}.csv`
    : `battery-${safeFilePart(amrId)}.csv`;
  beginCsv(res, fileName);
  res.write(csvLine(["time", "amr_id", "amr_name", "battery_%"]));
  for (const row of rows) {
    const battery = Number(row.battery_percentile);
    res.write(
      csvLine([
        stampLocal(row.logged_at),
        String(row.amr_id || "").trim(),
        String(row.amr_name || "").trim(),
        Number.isFinite(battery) ? battery.toFixed(1) : "",
      ])
    );
  }
}
