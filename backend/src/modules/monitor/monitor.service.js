import { createJsonStore } from "../../store/jsonStore.js";
import { createGate } from "../../store/asyncGate.js";
import fs from "node:fs";
import { mkdir, readdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { getAmrUiOperatorStatuses, listAmrIotStatusIo, listAmrOrderRunAuto, listAmrPictures, listAmrUiOperators, listConsoleLogWindows, listConsoleLogsByWindow, listConWindowStatus, listConAmrBatteryStatus, listConWindowStatusByAmrIds, resetAmrUiOperatorStatuses, saveAmrUiOperator, setAllAmrOrderRunAutoStatus, syncConAmrNumericToOperator, updateAmrUiOperatorStatus, updateAmrUiOperatorStatusValue, upsertAmrPicture, deleteAmrPicture } from "../../db/mysql.js";
import { getMapVertexes } from "../rcs/rcs.service.js";
import { getAmrLoadStatus, listAmrRawData } from "../rcs/amrRawData.service.js";
import { listStatus as listHeartbeat } from "../heartbeat/heartbeat.service.js";
import { getMonitorMapId } from "../settings/settings.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const withMonitorLock = createGate();
let monitorLockDepth = 0;

function lockMonitor(fn) {
  if (monitorLockDepth > 0) return fn();
  return withMonitorLock(async () => {
    monitorLockDepth += 1;
    try {
      return await fn();
    } finally {
      monitorLockDepth -= 1;
    }
  });
}

const store = createJsonStore(path.resolve(__dirname, "../../../data/monitor.json"), {
  widgets: [],
  running: false,
  board: { w: 960, h: 640, custom: false, showPointLabels: true },
});

const DEFAULT_BOARD = {
  w: 960,
  h: 640,
  custom: false,
  showPointLabels: true,
  showFrame: true,
  cropMinX: null,
  cropMaxX: null,
  cropMinY: null,
  cropMaxY: null,
};

function sanitizeCrop(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function sanitizeBoard(input = {}) {
  const w = Math.round(Number(input?.w ?? input?.width));
  const h = Math.round(Number(input?.h ?? input?.height));
  return {
    w: Number.isFinite(w) ? Math.min(4000, Math.max(480, w)) : DEFAULT_BOARD.w,
    h: Number.isFinite(h) ? Math.min(3000, Math.max(320, h)) : DEFAULT_BOARD.h,
    custom: Boolean(input?.custom),
    showPointLabels: input?.showPointLabels !== false && input?.show_point_labels !== false,
    showFrame: input?.showFrame !== false && input?.show_frame !== false,
    cropMinX: sanitizeCrop(input?.cropMinX ?? input?.crop_min_x),
    cropMaxX: sanitizeCrop(input?.cropMaxX ?? input?.crop_max_x),
    cropMinY: sanitizeCrop(input?.cropMinY ?? input?.crop_min_y),
    cropMaxY: sanitizeCrop(input?.cropMaxY ?? input?.crop_max_y),
  };
}

function readMonitorState() {
  const data = store.read() || {};
  return {
    widgets: Array.isArray(data.widgets) ? data.widgets.map(sanitizeWidget).filter(Boolean) : [],
    running: Boolean(data.running),
    board: sanitizeBoard(data.board),
    rawWidgets: Array.isArray(data.widgets) ? data.widgets : [],
  };
}

function writeMonitorState(widgets, running, board) {
  const current = store.read() || {};
  store.write({
    widgets: Array.isArray(widgets) ? widgets : [],
    running: Boolean(running),
    board: sanitizeBoard(board ?? current.board),
  });
}

const KINDS = new Set([
  "lamp",
  "text",
  "image",
  "numeric",
  "button",
  "datetime",
  "battery",
  "line",
  "pause",
  "resume",
  "cancel",
  "startstop",
  "wordlamp",
  "amrmonitor",
  "pen",
  "rect",
  "ellipse",
  "arrow",
  "note",
  "map",
  "windowlog",
]);

function isDrawKind(kind) {
  return kind === "pen" || kind === "rect" || kind === "ellipse" || kind === "arrow" || kind === "note";
}

function sanitizeDrawPoints(kind, value) {
  if (kind !== "pen" && kind !== "arrow") return [];
  const list = Array.isArray(value) ? value : [];
  return list
    .map((point) => ({ x: Number(point?.x), y: Number(point?.y) }))
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    .slice(0, 800)
    .map((point) => ({
      x: Math.max(0, Math.min(1, Math.round(point.x * 1000) / 1000)),
      y: Math.max(0, Math.min(1, Math.round(point.y * 1000) / 1000)),
    }));
}

function sanitizeStrokeWidth(kind, value) {
  if (kind !== "pen" && kind !== "arrow") return 0;
  const width = Number(value);
  if (!Number.isFinite(width)) return 3;
  return Math.min(24, Math.max(1, Math.round(width)));
}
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

export async function listUploadedImages() {
  let names = [];
  try {
    names = await readdir(IMAGE_DIR);
  } catch (err) {
    if (err?.code === "ENOENT") return [];
    throw err;
  }
  const nameByUrl = new Map();
  for (const widget of readMonitorState().widgets) {
    const src = String(widget?.imageSrc || "");
    const label = String(widget?.imageName || "").trim();
    if (src.startsWith("/api/monitor/images/") && label && !nameByUrl.has(src)) {
      nameByUrl.set(src, label);
    }
  }
  const images = [];
  for (const name of names) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(name)) continue;
    const ext = path.extname(name).toLowerCase();
    if (!IMAGE_MIME[ext]) continue;
    const full = path.resolve(IMAGE_DIR, name);
    if (!full.startsWith(IMAGE_DIR + path.sep)) continue;
    let info;
    try {
      info = await stat(full);
    } catch {
      continue;
    }
    if (!info.isFile()) continue;
    const url = `/api/monitor/images/${name}`;
    images.push({
      url,
      name: nameByUrl.get(url) || name,
      updatedAt: info.mtime.toISOString(),
    });
  }
  images.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return images;
}

function stripImageUrl(widget, url) {
  if (!widget || typeof widget !== "object") return widget;
  const next = { ...widget };
  if (next.imageSrc === url) {
    next.imageSrc = "";
    if ("imageName" in next) next.imageName = "";
  }
  if (Array.isArray(next.pictureMap)) {
    next.pictureMap = next.pictureMap.map((row) =>
      row && row.imageSrc === url ? { ...row, imageSrc: "" } : row
    );
  }
  return next;
}

export function deleteUploadedImage(filename) {
  return lockMonitor(() => deleteUploadedImageNow(filename));
}

async function deleteUploadedImageNow(filename) {
  const found = getUploadedImage(filename);
  if (!found) {
    const err = new Error("ไม่พบรูป");
    err.status = 404;
    throw err;
  }
  await unlink(found.path);
  const url = `/api/monitor/images/${path.basename(found.path)}`;
  const data = store.read() || {};
  const widgets = Array.isArray(data.widgets) ? data.widgets.map((widget) => stripImageUrl(widget, url)) : [];
  store.write({ ...data, widgets });
  return { ok: true, url };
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
  const raw = String(item?.name ?? "").trim().slice(0, 64);
  if (raw) return raw;
  if (kind !== "button") return "";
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
  const mode = String(value || "").trim();
  if (mode === "latch" || mode === "hidden" || mode === "set") return mode;
  return "momentary";
}

function sanitizeCheckLiftStatus(value) {
  return String(value || "").trim().toUpperCase() === "FULL" ? "FULL" : "EMPTY";
}

function sanitizeHideIds(value) {
  const list = Array.isArray(value) ? value : [];
  return [...new Set(list.map((id) => String(id || "").trim()).filter(Boolean))].slice(0, 80);
}

function sanitizePictureMap(value) {
  const list = Array.isArray(value) ? value : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const code = String(item?.code ?? item?.statusCode ?? item?.status_code ?? "").trim().slice(0, 32);
    const imageSrc = sanitizeImageSrc(item?.imageSrc ?? item?.image_src ?? item?.imageUrl ?? item?.image_url);
    if (!code || !imageSrc || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, imageSrc, name: String(item?.name || "").trim().slice(0, 64) });
    if (out.length >= 20) break;
  }
  if (!out.length) {
    return [
      { code: "0", imageSrc: "", name: "0" },
      { code: "1", imageSrc: "", name: "1" },
    ];
  }
  return out;
}

const AMR_MONITOR_FIELDS = new Set([
  "amrId",
  "amrName",
  "x",
  "y",
  "theta",
  "batteryPercentile",
  "status",
  "taskChainId",
  "loadStatus",
  "positionName",
]);

function sanitizeMonitorFields(value) {
  const list = Array.isArray(value) ? value : [];
  const out = [];
  for (const item of list) {
    const key = String(item || "").trim();
    if (!AMR_MONITOR_FIELDS.has(key) || out.includes(key)) continue;
    out.push(key);
  }
  return out.length ? out : ["amrName", "status", "positionName", "loadStatus"];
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

function isStartStopKind(kind) {
  return kind === "startstop";
}

function isButtonLike(kind) {
  return kind === "button" || isCommandKind(kind) || isStartStopKind(kind) || kind === "battery" || kind === "numeric";
}

function needsAmrId(kind) {
  return isCommandKind(kind) || kind === "battery" || kind === "amrmonitor";
}

function sanitizeAmrId(value) {
  const id = String(value ?? "1").trim().slice(0, 32);
  return /^[A-Za-z0-9._-]{1,32}$/.test(id) ? id : "1";
}

function sanitizeOptionalAmrId(value) {
  const id = String(value ?? "").trim().slice(0, 32);
  return /^[A-Za-z0-9._-]{1,32}$/.test(id) ? id : "";
}

function lampOnFromConWindowStatus(amrId, rows) {
  const id = String(amrId || "").trim();
  if (!id) return false;
  return (Array.isArray(rows) ? rows : []).some(
    (row) => String(row.amrId || "").trim() === id && String(row.status) === "3"
  );
}

function sanitizeShape(kind, value) {
  const shape = String(value || "").trim();
  if (shape === "rect" || shape === "round" || shape === "ellipse") return shape;
  if (kind === "lamp" || kind === "ellipse") return "ellipse";
  if (kind === "numeric") return "round";
  if (kind === "line" || kind === "rect" || kind === "pen" || kind === "arrow" || kind === "note") return "rect";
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

function sanitizeFontSize(value) {
  const size = Math.round(Number(value));
  if (!Number.isFinite(size) || size < 8) return 13;
  return Math.min(96, size);
}

function sanitizeMapFontSize(value) {
  const size = Math.round(Number(value));
  if (!Number.isFinite(size) || size < 8) return 12;
  return Math.min(96, size);
}

function sanitizeOptionalFontSize(value) {
  if (value == null || value === "" || Number(value) === 0) return 0;
  const size = Math.round(Number(value));
  if (!Number.isFinite(size) || size < 8) return 0;
  return Math.min(96, size);
}

function sanitizeFontBold(value) {
  const n = Math.round(Number(value));
  return n === 1 || n === 2 ? n : 0;
}

function sanitizeFontAlign(value) {
  const align = String(value || "").trim();
  return align === "left" || align === "center" || align === "right" ? align : "";
}

function sanitizeFontFamily(value) {
  const family = String(value || "").trim();
  return family === "sans" || family === "serif" || family === "mono" ? family : "";
}

function sanitizeFontTracking(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n === 0) return 0;
  return Math.min(16, Math.max(-4, n));
}

function sanitizeFontLeading(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 80) return 0;
  return Math.min(220, n);
}

function sanitizeOptionalColor(value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.toLowerCase() === "none") return "";
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw)) return raw;
  if (/^rgba?\([^)]+\)$/.test(raw)) return raw.slice(0, 64);
  return "";
}

function sanitizeDateFormat(value) {
  const id = String(value || "").trim();
  const allowed = new Set(["stack", "hms", "hm", "dmy", "dmy4", "hm_dmy", "hms_dmy", "dmy_hm", "dmy_hms", "hms_dmy4"]);
  return allowed.has(id) ? id : "stack";
}

function sanitizeRadius(kind, value) {
  const radius = Number(value);
  if (Number.isFinite(radius) && radius >= 0) return Math.min(80, Math.round(radius));
  if (kind === "line") return 99;
  if (kind === "button" || isCommandKind(kind) || isStartStopKind(kind) || kind === "battery" || kind === "numeric") return 8;
  return 6;
}

function sanitizeColor(value, fallback) {
  const raw = String(value ?? "").trim();
  if (raw === "transparent" || raw.toLowerCase() === "none") return "transparent";
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw)) return raw;
  if (/^rgba?\([^)]+\)$/.test(raw)) return raw.slice(0, 64);
  return fallback;
}

function defaultFillColor(kind) {
  if (isButtonLike(kind)) return "#12353a";
  if (kind === "line") return "#94a3b8";
  if (kind === "note") return "#3d3420";
  if (kind === "rect" || kind === "ellipse") return "rgba(94, 234, 212, 0.12)";
  if (kind === "windowlog") return "#101820";
  return "transparent";
}

function defaultBorderColor(kind) {
  if (isButtonLike(kind)) return "#5eead4";
  if (kind === "line" || kind === "pen" || kind === "arrow") return "transparent";
  if (kind === "rect" || kind === "ellipse" || kind === "note") return "#5eead4";
  if (kind === "lamp" || kind === "image") return "#64748b";
  if (kind === "windowlog") return "#5eead4";
  return "transparent";
}

function defaultFrontColor(kind) {
  if (kind === "datetime" || kind === "numeric" || isDrawKind(kind)) return "#5eead4";
  if (kind === "line") return "#94a3b8";
  return "#e8eef7";
}

function sanitizeImageAmount(value, fallback, min, max) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function imageAdjustOf(item) {
  return {
    imageBlur: sanitizeImageAmount(item?.imageBlur ?? item?.image_blur, 0, 0, 24),
    imageSharp: sanitizeImageAmount(item?.imageSharp ?? item?.image_sharp, 0, 0, 100),
    imageBright: sanitizeImageAmount(item?.imageBright ?? item?.image_bright, 100, 0, 200),
    imageContrast: sanitizeImageAmount(item?.imageContrast ?? item?.image_contrast, 100, 0, 200),
    imageSaturate: sanitizeImageAmount(item?.imageSaturate ?? item?.image_saturate, 100, 0, 200),
    imageFade: sanitizeImageAmount(item?.imageFade ?? item?.image_fade, 100, 0, 100),
    imageGray: sanitizeImageAmount(item?.imageGray ?? item?.image_gray, 0, 0, 100),
  };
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
          : isBindKind(kind) && (rawMode === "position" || String(item?.positionName || item?.position_name || "").trim())
            ? "position"
          : isBindKind(kind) && (rawMode === "window" || String(item?.windowName || item?.window_name || "").trim())
            ? "window"
            : "";
  const lamp = sanitizeLampBind(item, kind);
  const windowName =
    kind === "windowlog"
      ? String(item?.windowName || item?.window_name || "").trim().slice(0, 191)
      : kind === "lamp" && mode === "window"
        ? ""
        : isBindKind(kind) && mode === "window"
          ? String(item?.windowName || item?.window_name || "").trim().slice(0, 64)
          : "";
  const positionName =
    isBindKind(kind) && mode === "position"
      ? String(item?.positionName || item?.position_name || "").trim().slice(0, 128)
      : "";
  const checkLift = kind === "button" && Boolean(item?.checkLift ?? item?.check_lift);
  const checkLiftStatus = checkLift
    ? sanitizeCheckLiftStatus(item?.checkLiftStatus ?? item?.check_lift_status)
    : "";
  const legacy = kind === "button" && mode === "hidden" ? sanitizeHideIds(item?.hideIds ?? item?.hide_ids) : [];
  const hasSplit =
    kind === "button" &&
    mode === "hidden" &&
    (item?.hideIdsOn != null || item?.hideIdsOff != null || item?.hide_ids_on != null || item?.hide_ids_off != null);
  const hideWhenOn =
    kind === "button" && mode === "hidden" && String(item?.hideWhen ?? item?.hide_when ?? "").trim().toLowerCase() === "on";
  const hideIdsOn = hasSplit
    ? sanitizeHideIds(item?.hideIdsOn ?? item?.hide_ids_on)
    : hideWhenOn
      ? legacy
      : [];
  const hideIdsOff = hasSplit
    ? sanitizeHideIds(item?.hideIdsOff ?? item?.hide_ids_off)
    : hideWhenOn
      ? []
      : legacy;
  const hideIds = [...new Set([...hideIdsOn, ...hideIdsOff])];
  const hideWhen = hideWhenOn ? "on" : "off";
  const setWordId =
    kind === "button" && mode === "set"
      ? String(item?.setWordId || item?.set_word_id || "").trim().slice(0, 64)
      : "";
  const setValue =
    kind === "button" && mode === "set"
      ? String(item?.setValue ?? item?.set_value ?? "").trim().slice(0, 10)
      : "";
  const pictureMap = kind === "wordlamp" ? sanitizePictureMap(item?.pictureMap ?? item?.picture_map) : [];
  const monitorFields = kind === "amrmonitor" ? sanitizeMonitorFields(item?.monitorFields ?? item?.monitor_fields) : [];
  const showWindowStatus = kind === "amrmonitor" ? item?.showWindowStatus !== false && item?.show_window_status !== false : false;
  const boundOff = mode === "window" || mode === "program" || mode === "position";
  return {
    id: String(item?.id || randomUUID()),
    groupId: String(item?.groupId || item?.group_id || "").trim().slice(0, 64),
    kind,
    name: sanitizeName(item, kind),
    x: Number.isFinite(x) ? x : 40,
    y: Number.isFinite(y) ? y : 40,
    w: Number.isFinite(w) && w > 0 ? w : 80,
    h: Number.isFinite(h) && h > 0 ? h : 32,
    text: String(item?.text ?? "").slice(0, 200),
    nameOn: kind === "button" ? String(item?.nameOn ?? item?.name_on ?? "").trim().slice(0, 80) : "",
    nameOff: kind === "button" ? String(item?.nameOff ?? item?.name_off ?? "").trim().slice(0, 80) : "",
    imageOn: kind === "button" ? sanitizeImageSrc(item?.imageOn ?? item?.image_on) : "",
    imageOff: kind === "button" ? sanitizeImageSrc(item?.imageOff ?? item?.image_off) : "",
    fillOn: kind === "button" ? sanitizeColor(item?.fillOn ?? item?.fill_on ?? "", "") : "",
    imageSrc:
      kind === "image" || kind === "button" || isCommandKind(kind) || isStartStopKind(kind)
        ? sanitizeImageSrc(item?.imageSrc ?? item?.image_src)
        : "",
    imageName:
      (kind === "button" || isCommandKind(kind) || isStartStopKind(kind)) &&
      sanitizeImageSrc(item?.imageSrc ?? item?.image_src)
        ? String(item?.imageName ?? item?.image_name ?? "").trim().slice(0, 180)
        : "",
    mode,
    delaySec: kind === "button" && mode !== "hidden" ? sanitizeDelaySec(item?.delaySec ?? item?.delay_sec) : 0,
    windowName,
    positionName,
    checkLift,
    checkLiftStatus,
    hideIds,
    hideIdsOn,
    hideIdsOff,
    hideWhen,
    setWordId,
    setValue,
    hiddenButtonId:
      kind === "lamp" && mode === "window"
        ? String(item?.hiddenButtonId || item?.hidden_button_id || "").trim().slice(0, 64)
        : "",
    pictureMap,
    monitorFields,
    showWindowStatus,
    wordStatus: kind === "wordlamp" ? String(item?.wordStatus ?? item?.word_status ?? "0").trim().slice(0, 10) : "",
    windowRows: [],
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
    fontSize:
      kind === "text"
        ? sanitizeFontSize(item?.fontSize ?? item?.font_size)
        : kind === "map"
          ? sanitizeMapFontSize(item?.fontSize ?? item?.font_size)
          : sanitizeOptionalFontSize(item?.fontSize ?? item?.font_size),
    fontBold: sanitizeFontBold(item?.fontBold ?? item?.font_bold),
    fontItalic: Boolean(item?.fontItalic ?? item?.font_italic),
    fontUnderline: Boolean(item?.fontUnderline ?? item?.font_underline),
    fontStrike: Boolean(item?.fontStrike ?? item?.font_strike),
    fontUpper: Boolean(item?.fontUpper ?? item?.font_upper),
    fontAlign: sanitizeFontAlign(item?.fontAlign ?? item?.font_align),
    fontFamily: sanitizeFontFamily(item?.fontFamily ?? item?.font_family),
    fontTracking: sanitizeFontTracking(item?.fontTracking ?? item?.font_tracking),
    fontLeading: sanitizeFontLeading(item?.fontLeading ?? item?.font_leading),
    dateFormat: kind === "datetime" ? sanitizeDateFormat(item?.dateFormat ?? item?.date_format) : "",
    points: sanitizeDrawPoints(kind, item?.points),
    strokeWidth: sanitizeStrokeWidth(kind, item?.strokeWidth ?? item?.stroke_width),
    amrId:
      needsAmrId(kind) || checkLift || (isBindKind(kind) && mode === "position")
        ? sanitizeAmrId(item?.amrId ?? item?.amr_id)
        : kind === "lamp" && mode === "window"
          ? sanitizeOptionalAmrId(item?.amrId ?? item?.amr_id)
          : "",
    cropMinX: kind === "map" ? sanitizeCrop(item?.cropMinX ?? item?.crop_min_x) : null,
    cropMaxX: kind === "map" ? sanitizeCrop(item?.cropMaxX ?? item?.crop_max_x) : null,
    cropMinY: kind === "map" ? sanitizeCrop(item?.cropMinY ?? item?.crop_min_y) : null,
    cropMaxY: kind === "map" ? sanitizeCrop(item?.cropMaxY ?? item?.crop_max_y) : null,
    showPointLabels: kind === "map" ? item?.showPointLabels !== false && item?.show_point_labels !== false : false,
    ...(kind === "map"
      ? {
          showMapName: item?.showMapName !== false && item?.show_map_name !== false,
          showFrame: item?.showFrame !== false && item?.show_frame !== false,
          mapTitleColor: sanitizeOptionalColor(item?.mapTitleColor ?? item?.map_title_color),
        }
      : {}),
    ...(kind === "image" ? imageAdjustOf(item) : {}),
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
    if (widget.kind === "wordlamp") widget.wordStatus = "0";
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

export function getRun() {
  const data = store.read() || {};
  return { running: Boolean(data.running) };
}

export async function get() {
  const { widgets, running, board } = readMonitorState();
  if (!running) {
    return { widgets, running: false, board };
  }
  let sharedRaw = null;
  function loadAmrRaw() {
    if (!sharedRaw) {
      sharedRaw = listAmrRawData().catch((err) => {
        sharedRaw = null;
        throw err;
      });
    }
    return sharedRaw;
  }
  try {
    const statuses = await getAmrUiOperatorStatuses(widgets.map((widget) => widget.id));
    for (const widget of widgets) {
      if (!statuses.has(widget.id)) continue;
      if (widget.kind === "wordlamp") {
        widget.wordStatus = String(statuses.get(widget.id) ?? "0").trim() || "0";
        continue;
      }
      if (widget.kind === "button" || (isBindKind(widget.kind) && widget.mode !== "window" && widget.mode !== "program" && widget.mode !== "position" && !widget.ip)) {
        widget.on = statuses.get(widget.id) === "1";
      }
    }
  } catch {
    /* status overlay is optional */
  }
  try {
    const hasBoundLamp = widgets.some(
      (widget) => isBindKind(widget.kind) && widget.mode !== "window" && widget.mode !== "program" && widget.mode !== "position" && String(widget.ip || "").trim()
    );
    if (hasBoundLamp) {
      const ioRows = await listAmrIotStatusIo();
      for (const widget of widgets) {
        if (!isBindKind(widget.kind) || widget.mode === "window" || widget.mode === "position" || !widget.ip) continue;
        const hit = matchLampIo(widget, ioRows);
        widget.on = Number(hit?.status) === 1;
      }
    }
  } catch {
    /* live IO overlay is optional */
  }
  try {
    const hasPositionLamp = widgets.some(
      (widget) => isBindKind(widget.kind) && widget.mode === "position" && String(widget.positionName || "").trim()
    );
    if (hasPositionLamp) {
      const raw = await loadAmrRaw();
      const amrs = Array.isArray(raw?.amrs) ? raw.amrs : [];
      for (const widget of widgets) {
        if (!isBindKind(widget.kind) || widget.mode !== "position") continue;
        widget.on = amrAtPosition(widget, amrs);
      }
    }
  } catch {
    /* position overlay optional */
  }
  try {
    const hasOrderWindowLamp = widgets.some(
      (widget) => widget.kind === "numeric" && widget.mode === "window" && String(widget.windowName || "").trim()
    );
    if (hasOrderWindowLamp) {
      const windows = await listAmrOrderRunAuto();
      for (const widget of widgets) {
        if (widget.kind !== "numeric" || widget.mode !== "window") continue;
        const name = String(widget.windowName || "").trim().toLowerCase();
        const hit = windows.find((row) => String(row.window_name || "").trim().toLowerCase() === name);
        widget.on = String(hit?.status) === "3";
      }
    }
  } catch {
    /* window overlay is optional */
  }
  try {
    const lampWindows = widgets.filter((widget) => widget.kind === "lamp" && widget.mode === "window");
    if (lampWindows.length) {
      const amrIds = lampWindows.map((widget) => String(widget.amrId || "").trim()).filter(Boolean);
      const rows = amrIds.length ? await listConWindowStatusByAmrIds(amrIds) : [];
      for (const widget of lampWindows) {
        widget.on = lampOnFromConWindowStatus(widget.amrId, rows);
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
  try {
    const monitors = widgets.filter((widget) => widget.kind === "amrmonitor");
    if (monitors.length) {
      const monitorAmrId = (widget) => String(widget.amrId || "1").trim().slice(0, 32);
      const windowIds = [
        ...new Set(monitors.filter((widget) => widget.showWindowStatus).map(monitorAmrId).filter(Boolean)),
      ];
      const [raw, batteryRows, windowRows] = await Promise.all([
        loadAmrRaw(),
        listConAmrBatteryStatus(monitors.map((widget) => widget.amrId || "1")),
        windowIds.length ? listConWindowStatusByAmrIds(windowIds) : Promise.resolve([]),
      ]);
      const amrs = Array.isArray(raw?.amrs) ? raw.amrs : [];
      const chargingIds = new Set(
        batteryRows.filter((row) => row.status === "3" || Number(row.status) === 3).map((row) => row.amrId)
      );
      const windowsByAmr = new Map();
      for (const row of windowRows) {
        const key = String(row.amrId || "").trim();
        const bucket = windowsByAmr.get(key);
        if (bucket) bucket.push(row);
        else windowsByAmr.set(key, [row]);
      }
      for (const widget of monitors) {
        const wanted = String(widget.amrId || "1").trim();
        const amr = amrs.find((item) => String(item.id) === wanted) || null;
        widget.offline = !amr;
        widget.live = amr
          ? {
              amrId: amr.id,
              amrName: amr.name,
              x: amr.x,
              y: amr.y,
              theta: amr.theta,
              batteryPercentile: amr.batteryPercentile,
              status: amr.status,
              taskChainId: amr.taskChainId,
              loadStatus: amr.loadStatus,
              positionName: amr.positionName,
            }
          : null;
        widget.charging = Boolean(amr) && chargingIds.has(wanted);
        widget.windowRows = widget.showWindowStatus ? windowsByAmr.get(monitorAmrId(widget)) || [] : [];
      }
    }
  } catch {
    /* amr monitor overlay optional */
  }
  try {
    const wordlamps = widgets.filter((widget) => widget.kind === "wordlamp");
    if (wordlamps.some((widget) => !(widget.pictureMap || []).some((row) => row.imageSrc))) {
      const pictures = await listAmrPictures();
      for (const widget of wordlamps) {
        const map = Array.isArray(widget.pictureMap) ? widget.pictureMap : [];
        widget.pictureMap = map.map((row) => {
          if (row.imageSrc) return row;
          const hit = pictures.find((pic) => String(pic.statusCode) === String(row.code));
          return hit ? { ...row, imageSrc: hit.imageUrl, name: row.name || hit.name } : row;
        });
      }
    }
  } catch {
    /* picture fill optional */
  }
  return { widgets, running: true, board };
}

function widgetStatus(widget) {
  if (widget.kind === "wordlamp") return String(widget.wordStatus || "0").trim().slice(0, 10) || "0";
  if (widget.kind === "lamp" || widget.kind === "button" || widget.kind === "numeric") return widget.on ? "1" : "0";
  return "1";
}

function operatorName(widget) {
  if (widget.kind === "wordlamp") return String(widget.name || widget.text || "wordlamp").trim();
  if (widget.kind === "amrmonitor") return String(widget.name || `AMR ${widget.amrId || "1"}`).trim();
  if (widget.kind === "numeric" && (widget.mode === "program" || widget.asProgram || widget.mode === "programs")) {
    return String(widget.programName || widget.name || widget.kind).trim();
  }
  if (widget.kind === "button") return String(widget.name || widget.kind).trim();
  if (isBindKind(widget.kind)) {
    if (widget.kind === "lamp" && widget.mode === "window") {
      return String(widget.amrId || widget.name || widget.kind).trim();
    }
    if (widget.mode === "window") return String(widget.windowName || widget.name || widget.kind).trim();
    if (widget.mode === "position") return String(widget.positionName || widget.name || widget.kind).trim();
    return String(widget.ioCode || widget.ioName || widget.name || widget.kind).trim();
  }
  return String(widget.name || widget.text || widget.kind).trim();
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

export function save(input = {}) {
  return lockMonitor(() => saveNow(input));
}

async function saveNow(input = {}) {
  const current = readMonitorState();
  const widgets = Array.isArray(input.widgets) ? input.widgets.map(sanitizeWidget).filter(Boolean) : [];
  for (const widget of widgets) {
    if (!current.running) widget.on = false;
  }
  writeMonitorState(widgets, current.running, input.board ?? current.board);
  const { rows, parksOk } = await buildOperatorRows(widgets, { includeMap: current.running });
  await saveAmrUiOperator(rows, { preserveTypes: parksOk ? [] : ["park"] });
  if (!current.running) await resetIdleOperatorNodes(widgets);
  return { widgets, running: current.running, board: sanitizeBoard(input.board ?? current.board) };
}

function matchWindowRow(widget, windows) {
  const name = String(widget?.windowName || "").trim();
  if (!name) return null;
  return (Array.isArray(windows) ? windows : []).find((row) => String(row.window_name || "").trim() === name) || null;
}

function amrAtPosition(widget, amrs) {
  const want = String(widget?.positionName || "").trim().toLowerCase();
  if (!want) return false;
  const id = String(widget?.amrId || "1").trim();
  const list = Array.isArray(amrs) ? amrs : [];
  const amr = list.find((item) => String(item.id) === id) || (list.length === 1 ? list[0] : null);
  if (!amr) return false;
  return String(amr.positionName || "").trim().toLowerCase() === want;
}

export function setStatus(input = {}) {
  return lockMonitor(() => setStatusNow(input));
}

async function setStatusNow(input = {}) {
  const itemId = String(input.item_id || input.id || "").trim();
  const on = input.on === true || input.status === true || String(input.status) === "1";
  if (!itemId) {
    const error = new Error("ไม่พบปุ่มที่ต้องการอัปเดต");
    error.status = 400;
    throw error;
  }
  const { widgets, running, board } = readMonitorState();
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
  if (on && widget.checkLift) {
    const expect = sanitizeCheckLiftStatus(widget.checkLiftStatus);
    const amrId = widget.amrId || "1";
    const row = await getAmrLoadStatus(amrId);
    const load = String(row.loadStatus || "").trim().toUpperCase() || "EMPTY";
    const blocked = expect === "FULL" ? load === "FULL" : load === "EMPTY";
    if (blocked) {
      const error = new Error(`เช็ค lift ไม่ผ่าน (${load})`);
      error.status = 409;
      throw error;
    }
  }
  let wordlamp = null;
  if (on && widget.mode === "set") {
    const targetId = String(widget.setWordId || "").trim();
    const value = String(widget.setValue ?? "").trim().slice(0, 10) || "0";
    const target = widgets.find((item) => item.id === targetId && item.kind === "wordlamp");
    if (!target) {
      const error = new Error("ยังไม่ได้เลือก Word lamp");
      error.status = 400;
      throw error;
    }
    target.wordStatus = value;
    await updateAmrUiOperatorStatusValue(targetId, value);
    writeMonitorState(widgets, running, board);
    wordlamp = { id: target.id, wordStatus: value };
  }
  await updateAmrUiOperatorStatus(itemId, on);
  return {
    item_id: itemId,
    name: widget.name,
    status: on ? "1" : "0",
    wordlamp,
  };
}

export function setCount(input = {}) {
  return lockMonitor(() => setCountNow(input));
}

async function setCountNow(input = {}) {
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

export async function listOperators(type = "") {
  try {
    const rows = await listAmrUiOperators(type);
    return rows.map((row) => ({
      id: row.item_id,
      item_id: row.item_id,
      name: String(row.name || "").trim() || row.item_id,
      type: row.type,
      status: row.status,
    }));
  } catch {
    return [];
  }
}

export async function listWindows() {
  try {
    return await listAmrOrderRunAuto();
  } catch {
    return [];
  }
}

function queryNames(value) {
  const list = Array.isArray(value) ? value : value == null || value === "" ? [] : [value];
  const seen = new Set();
  const names = [];
  for (const item of list) {
    const name = String(item || "").trim().slice(0, 191);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

export async function listConsoleLogs(query = {}) {
  const requested = queryNames(query.window);
  const full = new Set(queryNames(query.full));
  const logs = {};
  if (!requested.length) {
    try {
      return { windows: await listConsoleLogWindows(), logs };
    } catch {
      return { windows: [], logs };
    }
  }
  for (const name of requested) {
    try {
      logs[name] = await listConsoleLogsByWindow(name, full.has(name) ? 400 : 10);
    } catch {
      logs[name] = [];
    }
  }
  return { logs };
}

export async function listConWindowStatusRows(query = {}) {
  try {
    const rows = await listConWindowStatus({
      windowName: query.window || query.windowName,
      amrId: query.amrId,
    });
    const amrs = [...new Set(rows.map((row) => String(row.amrId || "").trim()).filter(Boolean))];
    return { rows, amrs };
  } catch {
    return { rows: [], amrs: [] };
  }
}

function nextAutoDbStatus(input = {}, current = "1") {
  const requested = String(input.status ?? "").trim();
  if (requested === "0" || requested === "1") return requested === "1" ? "3" : "1";
  if (requested === "3") return "3";
  if (input.on === true) return "3";
  if (input.on === false) return "1";
  return String(current) === "3" ? "1" : "3";
}

export async function setAutoStatus(input = {}) {
  let current = "1";
  try {
    const rows = await listAmrOrderRunAuto();
    current = String(rows[0]?.status ?? "1");
  } catch {
    current = "1";
  }
  const next = nextAutoDbStatus(input, current);
  await setAllAmrOrderRunAutoStatus(next);
  const windows = await listWindows();
  return {
    status: next,
    on: next === "3",
    value: next === "3" ? "1" : "0",
    windows,
  };
}

export function syncRun(running) {
  return lockMonitor(() => syncRunNow(running));
}

async function syncRunNow(running) {
  const { rawWidgets, widgets } = readMonitorState();
  if (!running) {
    writeMonitorState(rawWidgets, false);
    await resetIdleOperatorNodes(widgets);
    try {
      await setAllAmrOrderRunAutoStatus("1");
    } catch {
      /* auto-run status optional */
    }
    return { widgets, running: false, board: readMonitorState().board };
  }

  const heartbeat = await listHeartbeat();
  const offline = offlineHeartbeatLabels(heartbeat);
  if (offline.length) {
    const error = new Error(`ระบบยังไม่พร้อม กรุณาตรวจสอบ: ${offline.join(", ")}`);
    error.status = 409;
    error.offline = offline;
    throw error;
  }

  try {
    const auto = await import("../autoCondition/autoCondition.service.js");
    await auto.assertWindowsReadyForRun();
    await auto.resyncOrderRunAuto();
  } catch (err) {
    if (err?.status === 409 && Array.isArray(err.failedWindows)) throw err;
    if (err?.status === 409 && String(err.message || "").includes("Auto condition")) throw err;
    console.error("resync amr_order_run_auto before run failed:", err.message);
  }

  writeMonitorState(rawWidgets, true);
  try {
    const auto = await import("../autoCondition/autoCondition.service.js");
    await auto.applyMaModeRunStatuses({ others: "run" });
  } catch (err) {
    console.error("apply auto window run statuses failed:", err?.message || err);
    try {
      await setAllAmrOrderRunAutoStatus("3");
    } catch {
      /* auto-run status optional */
    }
  }
  return get();
}

export async function listPictures() {
  return listAmrPictures();
}

export async function savePicture(input = {}) {
  let imageUrl = String(input.imageUrl ?? input.image_url ?? input.imageSrc ?? "").trim();
  if (!imageUrl && (input.data || input.mime)) {
    const uploaded = await saveUploadedImage(input);
    imageUrl = uploaded?.url || "";
  }
  return upsertAmrPicture({
    id: input.id,
    statusCode: input.statusCode ?? input.status_code ?? input.code,
    name: input.name,
    imageUrl,
  });
}

export async function removePicture(id) {
  return deleteAmrPicture(id);
}
