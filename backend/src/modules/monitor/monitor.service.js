import { createJsonStore } from "../../store/jsonStore.js";
import fs from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { getAmrUiOperatorStatuses, listAmrIotStatusIo, listAmrOrderRunAuto, resetAmrUiOperatorStatuses, saveAmrUiOperator, setAllAmrOrderRunAutoStatus, syncConAmrNumericToOperator, updateAmrUiOperatorStatus } from "../../db/mysql.js";
import { getMapVertexes } from "../rcs/rcs.service.js";
import { listStatus as listHeartbeat } from "../heartbeat/heartbeat.service.js";
import { getMonitorMapId } from "../settings/settings.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const store = createJsonStore(path.resolve(__dirname, "../../../data/monitor.json"), {
  widgets: [],
  running: false,
});

function readMonitorState() {
  const data = store.read() || {};
  return {
    widgets: Array.isArray(data.widgets) ? data.widgets.map(sanitizeWidget).filter(Boolean) : [],
    running: Boolean(data.running),
    rawWidgets: Array.isArray(data.widgets) ? data.widgets : [],
  };
}

function writeMonitorState(widgets, running) {
  store.write({
    widgets: Array.isArray(widgets) ? widgets : [],
    running: Boolean(running),
  });
}

const KINDS = new Set(["lamp", "text", "image", "numeric", "button", "datetime", "battery", "line", "pause", "resume", "cancel"]);
const IMAGE_DIR = path.resolve(__dirname, "../../../data/monitor-images");
const IMAGE_EXT = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};
const IMAGE_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function sanitizeImageSrc(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^\/api\/monitor\/images\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" || url.protocol === "https:") return raw.slice(0, 2048);
  } catch {
    /* ignore */
  }
  return "";
}

export async function saveUploadedImage({ mime, data } = {}) {
  const ext = IMAGE_EXT[String(mime || "").toLowerCase()];
  if (!ext) throw badRequest("รองรับเฉพาะไฟล์รูป JPG PNG WEBP GIF");
  const raw = String(data || "").replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
  let buf;
  try {
    buf = Buffer.from(raw, "base64");
  } catch {
    throw badRequest("ไฟล์รูปไม่ถูกต้อง");
  }
  if (!buf.length) throw badRequest("ไฟล์รูปไม่ถูกต้อง");
  if (buf.length > MAX_IMAGE_BYTES) throw badRequest("ไฟล์รูปใหญ่เกินไป");
  await mkdir(IMAGE_DIR, { recursive: true });
  const filename = `${randomUUID()}${ext}`;
  await writeFile(path.join(IMAGE_DIR, filename), buf);
  return { url: `/api/monitor/images/${filename}` };
}

export function getUploadedImage(filename) {
  const name = String(filename || "");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(name)) return null;
  const full = path.resolve(IMAGE_DIR, name);
  if (!full.startsWith(IMAGE_DIR + path.sep) && full !== IMAGE_DIR) return null;
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
  return { path: full, mime: IMAGE_MIME[path.extname(name).toLowerCase()] || "application/octet-stream" };
}

function isBindKind(kind) {
  return kind === "lamp" || kind === "numeric";
}

function sanitizeName(item, kind) {
  if (kind === "numeric" && (String(item?.mode || "").trim() === "program" || String(item?.mode || "").trim() === "programs" || Boolean(item?.asProgram ?? item?.as_program))) {
    return String(item?.programName || item?.program_name || item?.name || "").trim().slice(0, 64);
  }
  if (isBindKind(kind)) {
    const windowName = String(item?.windowName || item?.window_name || "").trim();
    if (String(item?.mode || "").trim() === "window" || windowName) {
      return windowName.slice(0, 64);
    }
    return String(item?.ioCode || item?.io_code || item?.name || "").trim().slice(0, 64);
  }
  const raw = String(item?.name ?? "").trim().slice(0, 64);
  if (raw) return raw;
  if (kind !== "button") return "";
  const fromText = String(item?.text ?? "").trim().slice(0, 64);
  if (fromText) return fromText;
  return `BTN_${String(item?.id || randomUUID()).replace(/-/g, "").slice(0, 8)}`;
}

function sanitizeLampBind(item, kind) {
  if (!isBindKind(kind)) return { ip: "", ioCode: "", ioName: "" };
  return {
    ip: String(item?.ip || "").trim().slice(0, 64),
    ioCode: String(item?.ioCode || item?.io_code || "").trim().slice(0, 16),
    ioName: String(item?.ioName || item?.io_name || "").trim().slice(0, 255),
  };
}

function matchLampIo(widget, rows) {
  const ip = String(widget?.ip || "").trim().toLowerCase();
  const code = String(widget?.ioCode || "").trim();
  const name = String(widget?.ioName || "").trim();
  if (!ip || (!code && !name)) return null;
  const list = Array.isArray(rows) ? rows : [];
  return (
    list.find(
      (row) => String(row.ip || "").trim().toLowerCase() === ip && code && String(row.ioCode || "") === code
    ) ||
    list.find(
      (row) => String(row.ip || "").trim().toLowerCase() === ip && name && String(row.name || "") === name
    ) ||
    null
  );
}

function sanitizeButtonMode(value) {
  return String(value || "").trim() === "latch" ? "latch" : "momentary";
}

function sanitizeCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(999999999, Math.round(n));
}

function sanitizeDelaySec(value) {
  const delay = Number(value);
  if (!Number.isFinite(delay)) return 1;
  return Math.min(60, Math.max(1, Math.round(delay)));
}

function isCommandKind(kind) {
  return kind === "pause" || kind === "resume" || kind === "cancel";
}

function needsAmrId(kind) {
  return isCommandKind(kind) || kind === "battery";
}

function sanitizeAmrId(value) {
  const id = String(value ?? "1").trim().slice(0, 32);
  return /^[A-Za-z0-9._-]{1,32}$/.test(id) ? id : "1";
}

function sanitizeShape(kind, value) {
  const shape = String(value || "").trim();
  if (shape === "rect" || shape === "round" || shape === "ellipse") return shape;
  if (kind === "lamp") return "ellipse";
  if (kind === "numeric") return "round";
  if (kind === "line") return "rect";
  return "round";
}

function sanitizeRotation(value) {
  const rotation = Number(value);
  if (!Number.isFinite(rotation)) return 0;
  let next = Math.round(rotation) % 360;
  if (next < 0) next += 360;
  if (next > 180) next -= 360;
  return next;
}

function sanitizeRadius(kind, value) {
  const radius = Number(value);
  if (Number.isFinite(radius) && radius >= 0) return Math.min(80, Math.round(radius));
  if (kind === "line") return 99;
  if (kind === "button" || isCommandKind(kind) || kind === "battery" || kind === "numeric") return 8;
  return 6;
}

function sanitizeColor(value, fallback) {
  const raw = String(value ?? "").trim();
  if (raw === "transparent") return "transparent";
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw)) return raw;
  if (/^rgba?\([^)]+\)$/.test(raw)) return raw.slice(0, 64);
  return fallback;
}

function defaultFillColor(kind) {
  if (kind === "button" || isCommandKind(kind) || kind === "battery" || kind === "numeric") return "#12353a";
  if (kind === "line") return "#94a3b8";
  return "transparent";
}

function defaultBorderColor(kind) {
  if (kind === "button" || isCommandKind(kind) || kind === "battery" || kind === "numeric") return "#5eead4";
  if (kind === "line") return "transparent";
  if (kind === "lamp" || kind === "image") return "#64748b";
  return "transparent";
}

function defaultFrontColor(kind) {
  if (kind === "datetime" || kind === "numeric") return "#5eead4";
  if (kind === "line") return "#94a3b8";
  return "#e8eef7";
}

function sanitizeWidget(item) {
  const kind = String(item?.kind || "").trim();
  if (!KINDS.has(kind)) return null;
  const x = Number(item.x);
  const y = Number(item.y);
  const w = Number(item.w);
  const h = Number(item.h);
  const rawMode = String(item?.mode || "").trim();
  const asProgram =
    kind === "numeric" && (rawMode === "program" || rawMode === "programs" || Boolean(item?.asProgram ?? item?.as_program));
  const mode =
    kind === "button"
      ? sanitizeButtonMode(item?.mode)
      : kind === "image"
        ? String(item?.mode || "").trim() === "cover"
          ? "cover"
          : "contain"
        : asProgram
          ? "program"
          : isBindKind(kind) && (rawMode === "window" || String(item?.windowName || item?.window_name || "").trim())
            ? "window"
            : "";
  const lamp = sanitizeLampBind(item, kind);
  const windowName =
    isBindKind(kind) && mode === "window"
      ? String(item?.windowName || item?.window_name || "").trim().slice(0, 64)
      : "";
  const boundOff = mode === "window" || mode === "program";
  return {
    id: String(item?.id || randomUUID()),
    kind,
    name: sanitizeName(item, kind),
    x: Number.isFinite(x) ? x : 40,
    y: Number.isFinite(y) ? y : 40,
    w: Number.isFinite(w) && w > 0 ? w : 80,
    h: Number.isFinite(h) && h > 0 ? h : 32,
    text: String(item?.text ?? "").slice(0, 200),
    imageSrc: kind === "image" ? sanitizeImageSrc(item?.imageSrc ?? item?.image_src) : "",
    mode,
    delaySec: kind === "button" ? sanitizeDelaySec(item?.delaySec ?? item?.delay_sec) : 0,
    windowName,
    ip: boundOff ? "" : lamp.ip,
    ioCode: boundOff ? "" : lamp.ioCode,
    ioName: boundOff ? "" : lamp.ioName,
    on: Boolean(item?.on),
    count: kind === "numeric" ? sanitizeCount(item?.count) : 0,
    lastOn: kind === "numeric" ? Boolean(item?.lastOn ?? item?.last_on) : false,
    asProgram: mode === "program",
    programName: kind === "numeric" ? String(item?.programName ?? item?.program_name ?? "").trim().slice(0, 64) : "",
    shape: sanitizeShape(kind, item?.shape),
    rotation: sanitizeRotation(item?.rotation),
    radius: sanitizeRadius(kind, item?.radius),
    fillColor: sanitizeColor(item?.fillColor, defaultFillColor(kind)),
    borderColor: sanitizeColor(item?.borderColor, defaultBorderColor(kind)),
    frontColor: sanitizeColor(item?.frontColor ?? item?.textColor, defaultFrontColor(kind)),
    amrId: needsAmrId(kind) ? sanitizeAmrId(item?.amrId ?? item?.amr_id) : "",
  };
}

async function resetIdleOperatorNodes(widgets) {
  try {
    await resetAmrUiOperatorStatuses();
  } catch {
    /* reset optional if storage is missing */
  }
  for (const widget of widgets) {
    widget.on = false;
  }
}

function offlineHeartbeatLabels(status) {
  const consoles = Array.isArray(status?.consoles) ? status.consoles : [];
  const checks = [
    ["AMR", consoles.find((item) => item.source === "amr")],
    ["IoT", consoles.find((item) => item.source === "iot")],
    ["Database", status?.database],
    ["RCS", status?.rcs],
  ];
  return checks.filter(([, item]) => !item?.online).map(([label]) => label);
}

export async function get() {
  const { widgets, running } = readMonitorState();
  if (!running) {
    return { widgets, running: false };
  }
  try {
    const statuses = await getAmrUiOperatorStatuses(widgets.map((widget) => widget.id));
    for (const widget of widgets) {
      if (!statuses.has(widget.id)) continue;
      if (widget.kind === "button" || (isBindKind(widget.kind) && widget.mode !== "window" && widget.mode !== "program" && !widget.ip)) {
        widget.on = statuses.get(widget.id) === "1";
      }
    }
  } catch {
    /* status overlay is optional */
  }
  try {
    const hasBoundLamp = widgets.some(
      (widget) => isBindKind(widget.kind) && widget.mode !== "window" && widget.mode !== "program" && String(widget.ip || "").trim()
    );
    if (hasBoundLamp) {
      const ioRows = await listAmrIotStatusIo();
      for (const widget of widgets) {
        if (!isBindKind(widget.kind) || widget.mode === "window" || !widget.ip) continue;
        const hit = matchLampIo(widget, ioRows);
        widget.on = Number(hit?.status) === 1;
      }
    }
  } catch {
    /* live IO overlay is optional */
  }
  try {
    const hasWindowLamp = widgets.some(
      (widget) => isBindKind(widget.kind) && widget.mode === "window" && String(widget.windowName || "").trim()
    );
    if (hasWindowLamp) {
      const windows = await listAmrOrderRunAuto();
      for (const widget of widgets) {
        if (!isBindKind(widget.kind) || widget.mode !== "window") continue;
        const name = String(widget.windowName || "").trim().toLowerCase();
        const hit = windows.find((row) => String(row.window_name || "").trim().toLowerCase() === name);
        widget.on = String(hit?.status) === "3";
      }
    }
  } catch {
    /* window overlay is optional */
  }
  try {
    const programWidgets = widgets.filter(
      (widget) => widget.kind === "numeric" && (widget.mode === "program" || widget.asProgram)
    );
    if (programWidgets.length) {
      await syncConAmrNumericToOperator();
      const statuses = await getAmrUiOperatorStatuses(programWidgets.map((widget) => widget.id));
      for (const widget of programWidgets) {
        widget.on = statuses.get(widget.id) === "1";
      }
    }
  } catch {
    /* numeric program overlay is optional */
  }
  return { widgets, running: true };
}

function widgetStatus(widget) {
  if (widget.kind === "lamp" || widget.kind === "button" || widget.kind === "numeric") return widget.on ? "1" : "0";
  return "1";
}

function operatorName(widget) {
  if (widget.kind === "numeric" && (widget.mode === "program" || widget.asProgram || widget.mode === "programs")) {
    return String(widget.programName || widget.name || widget.kind).trim();
  }
  if (widget.kind === "button") return String(widget.name || widget.text || widget.kind).trim();
  if (isBindKind(widget.kind)) {
    if (widget.mode === "window") return String(widget.windowName || widget.name || widget.kind).trim();
    return String(widget.ioCode || widget.ioName || widget.name || widget.kind).trim();
  }
  return String(widget.text || widget.kind).trim();
}

async function buildOperatorRows(widgets, { includeMap = false } = {}) {
  const rows = widgets.map((widget) => ({
    item_id: widget.id,
    type: widget.kind,
    name: operatorName(widget),
    program_name: widget.kind === "numeric" ? String(widget.programName || "").trim() : "",
    status: widgetStatus(widget),
    ui_json: widget,
  }));

  let parksOk = false;
  if (!includeMap) return { rows, parksOk };

  try {
    const mapId = await getMonitorMapId();
    const map = await getMapVertexes(mapId);
    parksOk = true;
    for (const park of map.parks || []) {
      rows.push({
        item_id: `park:${park.code}`.slice(0, 64),
        type: "park",
        name: String(park.code || "").trim(),
        status: "1",
        ui_json: {
          kind: "park",
          mapId,
          code: park.code,
          x: park.x,
          y: park.y,
          type: park.type,
          typeName: park.typeName,
        },
      });
    }
  } catch {
    /* parks optional if RCS is down — keep existing park rows */
  }

  return { rows, parksOk };
}

export async function save(input = {}) {
  const current = readMonitorState();
  const widgets = Array.isArray(input.widgets) ? input.widgets.map(sanitizeWidget).filter(Boolean) : [];
  for (const widget of widgets) {
    if (!current.running) widget.on = false;
  }
  writeMonitorState(widgets, current.running);
  const { rows, parksOk } = await buildOperatorRows(widgets, { includeMap: current.running });
  await saveAmrUiOperator(rows, { preserveTypes: parksOk ? [] : ["park"] });
  if (!current.running) await resetIdleOperatorNodes(widgets);
  return { widgets, running: current.running };
}

export async function setStatus(input = {}) {
  const itemId = String(input.item_id || input.id || "").trim();
  const on = input.on === true || input.status === true || String(input.status) === "1";
  if (!itemId) {
    const error = new Error("ไม่พบปุ่มที่ต้องการอัปเดต");
    error.status = 400;
    throw error;
  }
  const { widgets, running } = readMonitorState();
  if (!running) {
    const error = new Error("ยังไม่ได้กด run");
    error.status = 409;
    throw error;
  }
  const widget = widgets.find((item) => item.id === itemId);
  if (!widget || widget.kind !== "button") {
    const error = new Error("ปุ่มนี้ยังไม่ได้บันทึก");
    error.status = 404;
    throw error;
  }
  await updateAmrUiOperatorStatus(itemId, on);
  return {
    item_id: itemId,
    name: widget.name,
    status: on ? "1" : "0",
  };
}

export async function setCount(input = {}) {
  const itemId = String(input.item_id || input.id || "").trim();
  const count = sanitizeCount(input.count);
  if (!itemId) {
    const error = new Error("ไม่พบตัวนับที่ต้องการอัปเดต");
    error.status = 400;
    throw error;
  }
  const { widgets, running } = readMonitorState();
  const widget = widgets.find((item) => item.id === itemId);
  if (!widget || widget.kind !== "numeric") {
    const error = new Error("ตัวนับนี้ยังไม่ได้บันทึก");
    error.status = 404;
    throw error;
  }
  widget.count = count;
  widget.lastOn = Boolean(input.lastOn ?? input.last_on ?? widget.lastOn);
  writeMonitorState(widgets, running);
  return { item_id: itemId, count: widget.count, lastOn: Boolean(widget.lastOn) };
}

export async function listPrograms() {
  try {
    await syncConAmrNumericToOperator();
  } catch {
    /* sync optional if con_amr_numeric is missing */
  }
  const { widgets } = readMonitorState();
  const programs = widgets.filter(
    (widget) =>
      widget.kind === "numeric" &&
      (widget.mode === "program" || widget.asProgram) &&
      String(widget.programName || "").trim()
  );
  let statuses = new Map();
  try {
    statuses = await getAmrUiOperatorStatuses(programs.map((widget) => widget.id));
  } catch {
    /* operator status optional */
  }
  return programs.map((widget) => ({
    id: widget.id,
    name: String(widget.programName).trim(),
    count: sanitizeCount(widget.count),
    status: statuses.get(widget.id) === "1" ? "1" : "0",
  }));
}

export async function listWindows() {
  try {
    return await listAmrOrderRunAuto();
  } catch {
    return [];
  }
}

export async function syncRun(running) {
  const { rawWidgets, widgets } = readMonitorState();
  if (!running) {
    writeMonitorState(rawWidgets, false);
    await resetIdleOperatorNodes(widgets);
    try {
      await setAllAmrOrderRunAutoStatus("1");
    } catch {
      /* auto-run status optional */
    }
    return { widgets, running: false };
  }

  const heartbeat = await listHeartbeat();
  const offline = offlineHeartbeatLabels(heartbeat);
  if (offline.length) {
    const error = new Error(`ระบบยังไม่พร้อม กรุณาตรวจสอบ: ${offline.join(", ")}`);
    error.status = 409;
    error.offline = offline;
    throw error;
  }

  writeMonitorState(rawWidgets, true);
  try {
    await setAllAmrOrderRunAutoStatus("3");
  } catch {
    /* auto-run status optional */
  }
  return get();
}
