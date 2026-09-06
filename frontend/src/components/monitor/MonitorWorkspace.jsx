import { useCallback, useEffect, useRef, useState } from "react";
import { getMapParks, getOnlineAmr } from "@/services/mapService.js";
import { listMonitorPrograms, listMonitorWindows, uploadMonitorImage } from "@/services/monitorService.js";
import { listStatusIo } from "@/services/iotService.js";
import { getSettings, settingValue } from "@/services/settingsService.js";
import { MONITOR_MAP_ID } from "@/constants/config.js";
import { startPoll } from "@/utils/poll.js";
import { newId } from "@/utils/id.js";
import agvIcon from "@/assets/icons/agv_2.png";
import { usePrefs } from "@/hooks/usePrefs.js";

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;
const MAP_W = 960;
const MAP_H = 640;

export const MONITOR_TOOLS = [
  { kind: "lamp", label: "Lamp", hintKey: "tool.lamp" },
  { kind: "text", label: "Text", hintKey: "tool.text" },
  { kind: "numeric", label: "Numeric", hintKey: "tool.numeric" },
  { kind: "image", label: "Image", hintKey: "tool.image" },
  { kind: "button", label: "Button", hintKey: "tool.button" },
  { kind: "datetime", label: "Date time", hintKey: "tool.datetime" },
  { kind: "battery", label: "Battery", hintKey: "tool.battery" },
  { kind: "line", label: "Line", hintKey: "tool.line" },
  { kind: "pause", labelKey: "tool.pause", hintKey: "tool.pauseHint" },
  { kind: "resume", labelKey: "tool.resume", hintKey: "tool.resumeHint" },
  { kind: "cancel", labelKey: "tool.cancel", hintKey: "tool.cancelHint" },
];

const SIZES = {
  lamp: { w: 44, h: 44 },
  text: { w: 148, h: 28 },
  numeric: { w: 140, h: 56 },
  image: { w: 168, h: 120 },
  button: { w: 120, h: 40 },
  datetime: { w: 112, h: 54 },
  battery: { w: 132, h: 40 },
  line: { w: 180, h: 4 },
  pause: { w: 120, h: 40 },
  resume: { w: 120, h: 40 },
  cancel: { w: 120, h: 40 },
};

const DEFAULT_TEXT = {
  lamp: "",
  text: "Text",
  button: "Button",
  datetime: "",
  battery: "Battery",
  line: "",
  pause: "หยุดรถ",
  resume: "ทำงานต่อ",
  cancel: "ยกเลิกงาน",
};

function isCommandKind(kind) {
  return kind === "pause" || kind === "resume" || kind === "cancel";
}

function needsAmrId(kind) {
  return isCommandKind(kind) || kind === "battery";
}

const RESIZE_HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

function minSize(kind) {
  if (kind === "line") return { w: 24, h: 2 };
  if (kind === "lamp") return { w: 20, h: 20 };
  if (kind === "image") return { w: 48, h: 36 };
  if (kind === "numeric") return { w: 64, h: 32 };
  return { w: 28, h: 18 };
}

function wrapRotation(value) {
  const rotation = Number(value);
  if (!Number.isFinite(rotation)) return 0;
  let next = Math.round(rotation);
  while (next > 180) next -= 360;
  while (next < -180) next += 360;
  return next;
}

function currentTheme() {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function isTransparentColor(value) {
  const raw = String(value || "").trim().toLowerCase();
  return !raw || raw === "transparent";
}

function hexLuminance(color) {
  const hex = toColorInput(color, "");
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  const channel = (start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrastRatio(a, b) {
  const max = Math.max(a, b);
  const min = Math.min(a, b);
  return (max + 0.05) / (min + 0.05);
}

function hasDarkFill(kind) {
  return kind === "button" || isCommandKind(kind) || kind === "battery" || kind === "numeric";
}

function defaultFillColor(kind, theme = currentTheme()) {
  if (hasDarkFill(kind)) return theme === "light" ? "#4d55f3" : "#12353a";
  if (kind === "line") return theme === "light" ? "#8e96ff" : "#94a3b8";
  return "transparent";
}

function defaultBorderColor(kind, theme = currentTheme()) {
  if (hasDarkFill(kind)) return theme === "light" ? "#3b43e0" : "#5eead4";
  if (kind === "line") return "transparent";
  if (kind === "lamp" || kind === "image") return theme === "light" ? "#8e96ff" : "#64748b";
  return "transparent";
}

function defaultFrontColor(kind, theme = currentTheme()) {
  if (kind === "line") return theme === "light" ? "#4d55f3" : "#94a3b8";
  if (theme === "light") {
    if (hasDarkFill(kind)) return "#ffffff";
    return "#1a1c3d";
  }
  if (kind === "datetime" || kind === "numeric") return "#5eead4";
  return "#e8eef7";
}

function readableFrontColor(front, fill, kind, theme = currentTheme()) {
  const chosen = front || defaultFrontColor(kind, theme);
  const board = theme === "light" ? "#f7f9fc" : "#0c1017";
  const bg = isTransparentColor(fill) ? board : fill;
  const bgLum = hexLuminance(bg);
  const fgLum = hexLuminance(chosen);
  if (bgLum == null || fgLum == null) return chosen;
  if (contrastRatio(bgLum, fgLum) >= 3) return chosen;
  return bgLum > 0.45 ? "#1a1c3d" : "#f8fafc";
}

function toColorInput(value, fallback) {
  const raw = String(value || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  return fallback;
}

function widgetFrameStyle(widget, theme = currentTheme()) {
  const shape = widget.shape || "round";
  const radius = shape === "ellipse" ? 999 : shape === "rect" ? 0 : Number(widget.radius) || 8;
  const fill = widget.fillColor || defaultFillColor(widget.kind, theme);
  const border = widget.borderColor || defaultBorderColor(widget.kind, theme);
  return {
    left: widget.x,
    top: widget.y,
    width: widget.w,
    height: widget.h,
    borderRadius: shape === "ellipse" ? "50%" : radius,
    transform: widget.rotation ? `rotate(${widget.rotation}deg)` : undefined,
    background: fill,
    border: border === "transparent" ? "1px solid transparent" : `1px solid ${border}`,
    color: readableFrontColor(widget.frontColor, fill, widget.kind, theme),
    boxSizing: "border-box",
    overflow: widget.kind === "image" ? "hidden" : undefined,
  };
}

function ToolIcon({ kind }) {
  if (kind === "lamp") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="5" />
        <path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    );
  }
  if (kind === "text") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M5 7h14M12 7v12M8 19h8" />
      </svg>
    );
  }
  if (kind === "numeric") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="6" width="18" height="12" rx="2" />
        <path d="M8 10v4M12 9v6M16 10v4" />
      </svg>
    );
  }
  if (kind === "image") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <circle cx="8.5" cy="10" r="1.6" />
        <path d="M21 16l-5.2-5.2a1.5 1.5 0 0 0-2.1 0L6 18" />
      </svg>
    );
  }
  if (kind === "button") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="4" y="7" width="16" height="10" rx="5" />
      </svg>
    );
  }
  if (kind === "datetime") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="13" r="7" />
        <path d="M12 10v3.5l2 1.5M9 4h6" />
      </svg>
    );
  }
  if (kind === "battery") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="7" width="16" height="10" rx="2" />
        <path d="M19 10h2v4h-2M6 10h8v4H6z" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (kind === "pause") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="7" y="6" width="3.5" height="12" rx="0.8" fill="currentColor" />
        <rect x="13.5" y="6" width="3.5" height="12" rx="0.8" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "resume") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M8 6.5v11L18 12 8 6.5z" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (kind === "cancel") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="8" />
        <path d="M9 9l6 6M15 9l-6 6" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 12h16" />
    </svg>
  );
}

function defaultShape(kind) {
  if (kind === "lamp") return "ellipse";
  if (kind === "line") return "rect";
  return "round";
}

function sameIp(left, right) {
  return String(left || "").trim().toLowerCase() === String(right || "").trim().toLowerCase();
}

function matchLampIo(widget, rows) {
  const ip = String(widget?.ip || "").trim();
  const code = String(widget?.ioCode || "").trim();
  const name = String(widget?.ioName || "").trim();
  if (!ip || (!code && !name)) return null;
  const list = Array.isArray(rows) ? rows : [];
  return (
    list.find((row) => sameIp(row.ip, ip) && code && String(row.ioCode || "") === code) ||
    list.find((row) => sameIp(row.ip, ip) && name && String(row.name || "") === name) ||
    null
  );
}

function isProgramNumeric(widget) {
  return widget?.kind === "numeric" && (widget.mode === "program" || widget.asProgram);
}

function isWindowBind(widget) {
  if (isProgramNumeric(widget)) return false;
  return (widget?.kind === "lamp" || widget?.kind === "numeric") && (widget.mode === "window" || String(widget.windowName || "").trim());
}

function matchWindowRow(widget, windows) {
  const name = String(widget?.windowName || "").trim().toLowerCase();
  if (!name) return null;
  return (Array.isArray(windows) ? windows : []).find(
    (row) => String(row.window_name || "").trim().toLowerCase() === name
  ) || null;
}

function matchProgramRow(widget, programs = []) {
  const id = String(widget?.id || "").trim();
  const name = String(widget?.programName || "").trim().toLowerCase();
  const list = Array.isArray(programs) ? programs : [];
  return (
    list.find((row) => id && String(row.id || "").trim() === id) ||
    list.find((row) => name && String(row.name || "").trim().toLowerCase() === name) ||
    null
  );
}

function lampIsOn(widget, ioStatus, windows = [], programs = []) {
  if (isProgramNumeric(widget)) {
    const hit = matchProgramRow(widget, programs);
    if (hit) return String(hit.status) === "1";
    return Boolean(widget.on);
  }
  if (isWindowBind(widget)) {
    return String(matchWindowRow(widget, windows)?.status) === "3";
  }
  const bound = String(widget?.ip || "").trim() && (String(widget?.ioCode || "").trim() || String(widget?.ioName || "").trim());
  if (!bound) return Boolean(widget.on);
  if (!ioStatus.length) return Boolean(widget.on);
  return Number(matchLampIo(widget, ioStatus)?.status) === 1;
}

function uniqueIps(rows) {
  return [...new Set((rows || []).map((row) => String(row.ip || "").trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
}

function iosForIp(rows, ip) {
  return (rows || [])
    .filter((row) => sameIp(row.ip, ip))
    .slice()
    .sort((a, b) => {
      const type = String(a.ioType || "").localeCompare(String(b.ioType || ""));
      if (type) return type;
      return (Number(a.ioIndex) || 0) - (Number(b.ioIndex) || 0);
    });
}

function ioOptionLabel(row) {
  const code = String(row?.ioCode || "").trim();
  const name = String(row?.name || "").trim();
  if (code && name && name !== code) return `${code} · ${name}`;
  return code || name || "IO";
}

function clampZoom(value) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

function nextButtonName(widgets) {
  const used = new Set(
    (widgets || [])
      .filter((item) => item.kind === "button")
      .map((item) => String(item.name || "").trim())
  );
  let index = 1;
  let name = `BTN${String(index).padStart(2, "0")}`;
  while (used.has(name)) {
    index += 1;
    name = `BTN${String(index).padStart(2, "0")}`;
  }
  return name;
}

function nextProgramName(widgets, excludeId = "") {
  const used = new Set(
    (widgets || [])
      .filter((item) => item.kind === "numeric" && item.id !== excludeId)
      .map((item) => String(item.programName || "").trim().toLowerCase())
      .filter(Boolean)
  );
  let index = 1;
  let name = "Program";
  while (used.has(name.toLowerCase())) {
    index += 1;
    name = `Program ${index}`;
  }
  return name;
}

function createWidget(kind, x, y, widgets = []) {
  const size = SIZES[kind] || { w: 80, h: 32 };
  return {
    id: newId(),
    kind,
    name: kind === "button" ? nextButtonName(widgets) : "",
    x: Math.round(x - size.w / 2),
    y: Math.round(y - size.h / 2),
    w: size.w,
    h: size.h,
    text: DEFAULT_TEXT[kind] || "",
    imageSrc: "",
    count: kind === "numeric" ? 0 : 0,
    lastOn: false,
    asProgram: false,
    programName: "",
    mode: kind === "button" ? "momentary" : kind === "image" ? "contain" : "",
    delaySec: kind === "button" ? 1 : 0,
    windowName: "",
    ip: "",
    ioCode: "",
    ioName: "",
    on: false,
    shape: defaultShape(kind),
    rotation: 0,
    radius: kind === "line" ? 99 : kind === "button" || kind === "numeric" || needsAmrId(kind) ? 8 : 6,
    fillColor: defaultFillColor(kind),
    borderColor: defaultBorderColor(kind),
    frontColor: defaultFrontColor(kind),
    amrId: needsAmrId(kind) ? "1" : "",
  };
}

function typicalMag(points) {
  const mags = (points || [])
    .map((point) => Math.max(Math.abs(Number(point.x)), Math.abs(Number(point.y))))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (!mags.length) return 0;
  return mags[Math.floor(mags.length / 2)];
}

function alignToBoard(point, refPoints) {
  const x = Number(point.x);
  const y = Number(point.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const ref = typicalMag(refPoints);
  const val = Math.max(Math.abs(x), Math.abs(y));
  if (ref && val) {
    const ratio = ref / val;
    if (ratio > 80 && ratio < 1500) return { ...point, x: x * 1000, y: y * 1000 };
    if (ratio < 1 / 80 && ratio > 1 / 1500) return { ...point, x: x / 1000, y: y / 1000 };
  }
  return { ...point, x, y };
}

function toScreenFromBounds(bounds, x, y) {
  if (!bounds) return { x: MAP_W / 2, y: MAP_H / 2 };
  let { minX, maxX, minY, maxY } = bounds;
  if (minX === maxX) {
    minX -= 1;
    maxX += 1;
  }
  if (minY === maxY) {
    minY -= 1;
    maxY += 1;
  }
  const pad = 56;
  const scale = Math.min((MAP_W - pad * 2) / (maxX - minX), (MAP_H - pad * 2) / (maxY - minY));
  return {
    x: pad + (x - minX) * scale,
    y: MAP_H - pad - (y - minY) * scale,
  };
}

function expandBounds(prev, points) {
  let next = prev;
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if (!next) {
      next = { minX: point.x, maxX: point.x, minY: point.y, maxY: point.y };
      continue;
    }
    next = {
      minX: Math.min(next.minX, point.x),
      maxX: Math.max(next.maxX, point.x),
      minY: Math.min(next.minY, point.y),
      maxY: Math.max(next.maxY, point.y),
    };
  }
  return next;
}

function pickAmr(amrs, amrId) {
  const id = String(amrId || "1").trim();
  const list = Array.isArray(amrs) ? amrs : [];
  return list.find((item) => String(item.id) === id) || (list.length === 1 ? list[0] : null);
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatClock(date) {
  const d = date instanceof Date ? date : new Date();
  return {
    time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
    date: `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${pad2(d.getFullYear() % 100)}`,
  };
}

function batteryLevel(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return { text: "—", pct: 0, tone: "" };
  const pct = Math.max(0, Math.min(100, n));
  return {
    text: `${pct.toFixed(1)}%`,
    pct,
    tone: pct < 20 ? " is-low" : pct < 50 ? " is-mid" : " is-ok",
  };
}

function WidgetBody({ widget, running, now, onSetOn, onCommand, ioStatus, commandBusy, amrs, windows, programs }) {
  if (widget.kind === "lamp") {
    const on = Boolean(running) && lampIsOn(widget, ioStatus, windows, programs);
    const windowBound = isWindowBind(widget);
    const bound = windowBound
      ? widget.windowName || "window"
      : [widget.ip, widget.ioCode || widget.ioName].filter(Boolean).join(" · ");
    const liveLabel = windowBound ? (on ? "3 · ติด" : "1 · ดับ") : on ? "1" : "0";
    const title = running
      ? bound
        ? `${bound} · ${liveLabel}`
        : liveLabel
      : bound
        ? `${bound} · รอ run`
        : "รอ run";
    return <span className={"mon-lamp" + (on ? " is-on" : "")} title={title} />;
  }
  if (widget.kind === "text") {
    return <span className="mon-text">{widget.text || "Text"}</span>;
  }
  if (widget.kind === "numeric") {
    const on = Boolean(running) && lampIsOn(widget, ioStatus, windows, programs);
    const value = Math.max(0, Math.round(Number(widget.count) || 0));
    const windowBound = isWindowBind(widget);
    const programBound = isProgramNumeric(widget);
    const bound = programBound
      ? widget.programName || "program"
      : windowBound
        ? widget.windowName || "window"
        : [widget.ip, widget.ioCode || widget.ioName].filter(Boolean).join(" · ");
    const liveLabel = windowBound ? (on ? "3 · ติด" : "1 · ดับ") : on ? "1" : "0";
    const title = running
      ? bound
        ? `${bound} · ${liveLabel}`
        : liveLabel
      : bound
        ? `${bound} · รอ run`
        : "รอ run";
    const label = isProgramNumeric(widget) ? widget.programName || widget.text : widget.text;
    return (
      <span className={"mon-numeric" + (on ? " is-on" : "")} title={title}>
        <span className="mon-numeric-value">{value}</span>
        {label ? <span className="mon-numeric-label">{label}</span> : null}
      </span>
    );
  }
  if (widget.kind === "image") {
    if (!widget.imageSrc) {
      return <span className="mon-image-empty">รูปภาพ</span>;
    }
    return (
      <img
        className={"mon-image" + (widget.mode === "cover" ? " is-cover" : "")}
        src={widget.imageSrc}
        alt=""
        draggable={false}
      />
    );
  }
  if (isCommandKind(widget.kind)) {
    const live = Boolean(running);
    const busy = commandBusy === widget.id;
    return (
      <button
        className={"mon-button" + (busy ? " is-on" : "")}
        type="button"
        disabled={!live || busy}
        title={live ? `AMR ${widget.amrId || "1"}` : "รอ run"}
        onPointerDown={(event) => {
          if (!live || busy) return;
          event.stopPropagation();
          onCommand?.(widget);
        }}
      >
        {widget.text || MONITOR_TOOLS.find((item) => item.kind === widget.kind)?.label || widget.kind}
      </button>
    );
  }
  if (widget.kind === "button") {
    const live = Boolean(running);
    const delayMode = widget.mode !== "latch";
    const delaySec = Math.max(1, Math.round(Number(widget.delaySec) || 1));
    return (
      <button
        className={"mon-button" + (live && widget.on ? " is-on" : "")}
        type="button"
        disabled={!live}
        title={
          delayMode
            ? `${widget.name || "Button"} · ${delaySec} วิ`
            : widget.name || "Button"
        }
        onPointerDown={(event) => {
          if (!live) return;
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          onSetOn?.(delayMode ? true : !widget.on);
        }}
        onPointerUp={(event) => {
          if (!live) return;
          event.stopPropagation();
        }}
      >
        {widget.text || widget.name || "Button"}
      </button>
    );
  }
  if (widget.kind === "datetime") {
    const clock = formatClock(now);
    return (
      <span className="mon-datetime">
        <span className="mon-datetime-time">{clock.time}</span>
        <span className="mon-datetime-date">{clock.date}</span>
      </span>
    );
  }
  if (widget.kind === "battery") {
    const amr = pickAmr(amrs, widget.amrId);
    const level = batteryLevel(amr?.batteryPercentile);
    const live = Boolean(running);
    const label = live ? level.text : widget.text || "Battery";
    const title = live
      ? amr
        ? `${amr.name || amr.id} · ${level.text}`
        : `รอ AMR ${widget.amrId || "1"}`
      : "รอ run";
    return (
      <span className={"mon-battery" + (live ? level.tone : "")} title={title}>
        <span className="mon-battery-track" aria-hidden="true">
          <span className="mon-battery-fill" style={{ width: live ? `${level.pct}%` : "0%" }} />
        </span>
        <span className="mon-battery-label">{label}</span>
      </span>
    );
  }
  return <span className="mon-line" />;
}

export function MonitorWorkspace({ widgets, onChange, onStatus, onCount, onCommand, running, locked = false, fullscreen = false }) {
  const { t, theme } = usePrefs();
  const canEdit = !locked && !running;
  const [parks, setParks] = useState([]);
  const [amrs, setAmrs] = useState([]);
  const [boardBounds, setBoardBounds] = useState(null);
  const [mapError, setMapError] = useState("");
  const [amrError, setAmrError] = useState("");
  const [commandBusyId, setCommandBusyId] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [settingsId, setSettingsId] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState("");
  const [ioStatus, setIoStatus] = useState([]);
  const [windows, setWindows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [mapId, setMapId] = useState(MONITOR_MAP_ID);
  const [now, setNow] = useState(() => new Date());
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [panning, setPanning] = useState(false);
  const viewportRef = useRef(null);
  const panRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const dragRef = useRef(null);
  const resizeRef = useRef(null);
  const rotateRef = useRef(null);
  const lastClickRef = useRef({ id: "", at: 0, moved: false });
  const delayTimersRef = useRef(new Map());
  const onStatusRef = useRef(onStatus);
  const onCountRef = useRef(onCount);
  const numericPrevRef = useRef(new Map());
  const viewRef = useRef({ zoom: 1, pan: { x: 24, y: 24 } });
  const toScreenRef = useRef((x, y) => ({ x, y }));
  const boundsRef = useRef(null);
  viewRef.current = { zoom, pan };
  onStatusRef.current = onStatus;
  onCountRef.current = onCount;
  const liveLamps =
    running &&
    widgets.some(
      (item) =>
        (item.kind === "lamp" || item.kind === "numeric") &&
        item.mode !== "window" &&
        item.mode !== "program" &&
        !item.asProgram &&
        String(item.ip || "").trim()
    );
  const liveWindowLamps =
    running &&
    widgets.some(
      (item) =>
        (item.kind === "lamp" || item.kind === "numeric") &&
        item.mode === "window" &&
        String(item.windowName || "").trim()
    );
  const livePrograms =
    running && widgets.some((item) => isProgramNumeric(item) && String(item.programName || "").trim());

  useEffect(() => {
    let alive = true;
    getSettings()
      .then((data) => {
        if (!alive) return;
        const next = Number(settingValue(data, "monitor_map_id", MONITOR_MAP_ID));
        if (Number.isInteger(next) && next > 0) setMapId(next);
      })
      .catch(() => {
        if (alive) setMapId(MONITOR_MAP_ID);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!canEdit || !settingsId) return undefined;
    let alive = true;
    const widget = widgets.find((item) => item.id === settingsId);
    if (widget?.kind === "lamp" || widget?.kind === "numeric") {
      listStatusIo()
        .then((rows) => {
          if (!alive) return;
          setIoStatus(Array.isArray(rows) ? rows : []);
        })
        .catch(() => {
          if (alive) setIoStatus([]);
        });
      listMonitorWindows()
        .then((data) => {
          if (!alive) return;
          setWindows(Array.isArray(data?.windows) ? data.windows : []);
        })
        .catch(() => {
          if (alive) setWindows([]);
        });
      if (widget?.kind === "numeric") {
        listMonitorPrograms()
          .then((data) => {
            if (!alive) return;
            setPrograms(Array.isArray(data?.programs) ? data.programs : []);
          })
          .catch(() => {
            if (alive) setPrograms([]);
          });
      }
    }
    return () => {
      alive = false;
    };
  }, [canEdit, settingsId]);

  useEffect(() => {
    if (!liveLamps) return undefined;
    let alive = true;
    const stop = startPoll(async () => {
      try {
        const rows = await listStatusIo();
        if (!alive) return;
        setIoStatus(Array.isArray(rows) ? rows : []);
      } catch {
        if (alive) setIoStatus([]);
      }
    }, 2000);
    return () => {
      alive = false;
      stop();
    };
  }, [liveLamps]);

  useEffect(() => {
    if (!liveWindowLamps) return undefined;
    let alive = true;
    const stop = startPoll(async () => {
      try {
        const data = await listMonitorWindows();
        if (!alive) return;
        setWindows(Array.isArray(data?.windows) ? data.windows : []);
      } catch {
        if (alive) setWindows([]);
      }
    }, 2000);
    return () => {
      alive = false;
      stop();
    };
  }, [liveWindowLamps]);

  useEffect(() => {
    if (!livePrograms) return undefined;
    let alive = true;
    const stop = startPoll(async () => {
      try {
        const data = await listMonitorPrograms();
        if (!alive) return;
        setPrograms(Array.isArray(data?.programs) ? data.programs : []);
      } catch {
        if (alive) setPrograms([]);
      }
    }, 2000);
    return () => {
      alive = false;
      stop();
    };
  }, [livePrograms]);

  useEffect(() => {
    if (!running) {
      numericPrevRef.current.clear();
      return undefined;
    }
    const numerics = widgets.filter((item) => item.kind === "numeric");
    if (!numerics.length) return undefined;
    for (const widget of numerics) {
      const boundIo = widget.mode !== "window" && widget.mode !== "program" && !widget.asProgram && String(widget.ip || "").trim();
      const boundWindow = widget.mode === "window" && String(widget.windowName || "").trim();
      const boundProgram = isProgramNumeric(widget);
      if (boundIo && !ioStatus.length) continue;
      if (boundWindow && !windows.length) continue;
      if (boundProgram && !programs.length) continue;
      const on = lampIsOn(widget, ioStatus, windows, programs);
      if (!numericPrevRef.current.has(widget.id)) {
        numericPrevRef.current.set(widget.id, on);
        continue;
      }
      const prev = numericPrevRef.current.get(widget.id);
      numericPrevRef.current.set(widget.id, on);
      if (prev === false && on === true) {
        const count = Math.max(0, Math.round(Number(widget.count) || 0)) + 1;
        onCountRef.current?.(widget.id, count, on);
      }
    }
    return undefined;
  }, [running, widgets, ioStatus, windows, programs]);

  useEffect(() => {
    if (!canEdit) {
      setSelectedId("");
      setSettingsId("");
    }
  }, [canEdit]);

  useEffect(() => {
    if (running) return undefined;
    for (const timer of delayTimersRef.current.values()) clearTimeout(timer);
    delayTimersRef.current.clear();
    return undefined;
  }, [running]);

  useEffect(() => {
    return () => {
      for (const timer of delayTimersRef.current.values()) clearTimeout(timer);
      delayTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!canEdit) return undefined;
    function onKey(event) {
      if (event.key === "Escape") {
        setSettingsId("");
        return;
      }
      if (event.key !== "Delete") return;
      if (event.target?.closest?.("input, textarea, select")) return;
      const id = settingsId || selectedId;
      if (!id) return;
      event.preventDefault();
      onChange(widgets.filter((item) => item.id !== id));
      setSelectedId("");
      setSettingsId("");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit, selectedId, settingsId, widgets, onChange]);

  useEffect(() => {
    if (!running) {
      setParks([]);
      setMapError("");
      setBoardBounds(null);
      boundsRef.current = null;
      toScreenRef.current = (x, y) => ({ x: MAP_W / 2, y: MAP_H / 2 });
      return undefined;
    }

    let alive = true;
    getMapParks(mapId)
      .then((rows) => {
        if (!alive) return;
        setParks(Array.isArray(rows) ? rows : []);
        setMapError("");
      })
      .catch((err) => {
        if (!alive) return;
        setParks([]);
        setMapError(err.message);
      });
    return () => {
      alive = false;
    };
  }, [running, mapId]);

  useEffect(() => {
    if (!running) {
      setAmrs([]);
      setAmrError("");
      return undefined;
    }
    let alive = true;
    const stop = startPoll(async () => {
      try {
        const rows = await getOnlineAmr();
        if (!alive) return;
        setAmrs(Array.isArray(rows) ? rows : []);
        setAmrError("");
      } catch (err) {
        if (!alive) return;
        setAmrError(err.message);
      }
    }, 1000);
    return () => {
      alive = false;
      stop();
    };
  }, [running]);

  useEffect(() => {
    if (!running) {
      boundsRef.current = null;
      setBoardBounds(null);
      return undefined;
    }
    const aligned = (amrs || []).map((amr) => alignToBoard(amr, parks)).filter(Boolean);
    const next = expandBounds(boundsRef.current, [...parks, ...aligned]);
    if (!next) return undefined;
    const prev = boundsRef.current;
    const changed =
      !prev ||
      prev.minX !== next.minX ||
      prev.maxX !== next.maxX ||
      prev.minY !== next.minY ||
      prev.maxY !== next.maxY;
    boundsRef.current = next;
    if (changed) setBoardBounds({ ...next });
    toScreenRef.current = (x, y) => toScreenFromBounds(next, x, y);
    return undefined;
  }, [running, parks, amrs]);

  useEffect(() => {
    if (!running) return undefined;
    const clockTimer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(clockTimer);
  }, [running]);

  const zoomAtPoint = useCallback((nextZoom, clientX, clientY) => {
    const viewport = viewportRef.current;
    const { zoom: currentZoom, pan: currentPan } = viewRef.current;
    if (!viewport) {
      setZoom(nextZoom);
      return;
    }
    const rect = viewport.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const worldX = (mx - currentPan.x) / currentZoom;
    const worldY = (my - currentPan.y) / currentZoom;
    setPan({ x: mx - worldX * nextZoom, y: my - worldY * nextZoom });
    setZoom(nextZoom);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    function onWheel(event) {
      event.preventDefault();
      const { zoom: currentZoom } = viewRef.current;
      const next = clampZoom(currentZoom + (event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP));
      if (next === currentZoom) return;
      zoomAtPoint(next, event.clientX, event.clientY);
    }
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [zoomAtPoint]);

  function clientToWorld(clientX, clientY) {
    const viewport = viewportRef.current;
    const { zoom: currentZoom, pan: currentPan } = viewRef.current;
    if (!viewport) return { x: 0, y: 0 };
    const rect = viewport.getBoundingClientRect();
    return {
      x: (clientX - rect.left - currentPan.x) / currentZoom,
      y: (clientY - rect.top - currentPan.y) / currentZoom,
    };
  }

  function applyDrop(event) {
    event.preventDefault();
    if (!canEdit) return;
    const kind = event.dataTransfer.getData("text/plain");
    if (!MONITOR_TOOLS.some((item) => item.kind === kind)) return;
    const point = clientToWorld(event.clientX, event.clientY);
    onChange([...widgets, createWidget(kind, point.x, point.y, widgets)]);
  }

  function onPointerDown(event) {
    if (
      event.target.closest("[data-widget-id]") ||
      event.target.closest("button, input, select") ||
      event.target.closest("[data-resize-handle], [data-rotate-handle]")
    ) {
      return;
    }
    const middle = event.button === 1;
    const left = event.button === 0;
    if (!middle && !left) return;
    event.preventDefault();
    setSelectedId("");
    setSettingsId("");
    panRef.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    setPanning(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event) {
    if (resizeRef.current && canEdit) {
      const { id, handle, ox, oy, ow, oh, sx, sy, kind } = resizeRef.current;
      const min = minSize(kind);
      const dx = (event.clientX - sx) / zoom;
      const dy = (event.clientY - sy) / zoom;
      let x = ox;
      let y = oy;
      let w = ow;
      let h = oh;
      if (handle.includes("e")) w = Math.max(min.w, Math.round(ow + dx));
      if (handle.includes("s")) h = Math.max(min.h, Math.round(oh + dy));
      if (handle.includes("w")) {
        w = Math.max(min.w, Math.round(ow - dx));
        x = Math.round(ox + (ow - w));
      }
      if (handle.includes("n")) {
        h = Math.max(min.h, Math.round(oh - dy));
        y = Math.round(oy + (oh - h));
      }
      onChange(widgets.map((item) => (item.id === id ? { ...item, x, y, w, h } : item)));
      return;
    }
    if (rotateRef.current && canEdit) {
      const { id, cx, cy, startDeg, origin } = rotateRef.current;
      const point = clientToWorld(event.clientX, event.clientY);
      const deg = (Math.atan2(point.y - cy, point.x - cx) * 180) / Math.PI;
      onChange(
        widgets.map((item) =>
          item.id === id ? { ...item, rotation: wrapRotation(origin + (deg - startDeg)) } : item
        )
      );
      return;
    }
    if (dragRef.current && canEdit) {
      const { id, ox, oy, sx, sy } = dragRef.current;
      const dist = Math.hypot(event.clientX - sx, event.clientY - sy);
      if (!dragRef.current.moved) {
        if (dist < 6) return;
        dragRef.current.moved = true;
        lastClickRef.current.moved = true;
      }
      const dx = (event.clientX - sx) / zoom;
      const dy = (event.clientY - sy) / zoom;
      onChange(
        widgets.map((item) => (item.id === id ? { ...item, x: Math.round(ox + dx), y: Math.round(oy + dy) } : item))
      );
      return;
    }
    if (!panRef.current.active) return;
    setPan({
      x: panRef.current.originX + (event.clientX - panRef.current.startX),
      y: panRef.current.originY + (event.clientY - panRef.current.startY),
    });
  }

  function onPointerUp(event) {
    resizeRef.current = null;
    rotateRef.current = null;
    dragRef.current = null;
    panRef.current.active = false;
    setPanning(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  }

  function startWidgetDrag(event, widget) {
    if (!canEdit) return;
    if (event.target.closest("[data-resize-handle], [data-rotate-handle]")) return;
    event.stopPropagation();
    const now = Date.now();
    const prev = lastClickRef.current;
    if (prev.id === widget.id && now - prev.at < 450 && !prev.moved) {
      lastClickRef.current = { id: "", at: 0, moved: false };
      dragRef.current = null;
      setSelectedId(widget.id);
      setSettingsId(widget.id);
      return;
    }
    setSelectedId(widget.id);
    lastClickRef.current = { id: widget.id, at: now, moved: false };
    dragRef.current = {
      id: widget.id,
      ox: widget.x,
      oy: widget.y,
      sx: event.clientX,
      sy: event.clientY,
      moved: false,
    };
    viewportRef.current?.setPointerCapture?.(event.pointerId);
  }

  function startResize(event, widget, handle) {
    if (!canEdit) return;
    event.stopPropagation();
    event.preventDefault();
    setSelectedId(widget.id);
    resizeRef.current = {
      id: widget.id,
      handle,
      kind: widget.kind,
      ox: widget.x,
      oy: widget.y,
      ow: widget.w,
      oh: widget.h,
      sx: event.clientX,
      sy: event.clientY,
    };
    viewportRef.current?.setPointerCapture?.(event.pointerId);
  }

  function startRotate(event, widget) {
    if (!canEdit) return;
    event.stopPropagation();
    event.preventDefault();
    setSelectedId(widget.id);
    const cx = widget.x + widget.w / 2;
    const cy = widget.y + widget.h / 2;
    const point = clientToWorld(event.clientX, event.clientY);
    rotateRef.current = {
      id: widget.id,
      cx,
      cy,
      startDeg: (Math.atan2(point.y - cy, point.x - cx) * 180) / Math.PI,
      origin: widget.rotation || 0,
    };
    viewportRef.current?.setPointerCapture?.(event.pointerId);
  }

  function zoomBy(step) {
    const viewport = viewportRef.current;
    if (!viewport) {
      setZoom((z) => clampZoom(z + step));
      return;
    }
    const rect = viewport.getBoundingClientRect();
    zoomAtPoint(clampZoom(zoom + step), rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  const alignedAmrs = amrs.map((amr) => alignToBoard(amr, parks)).filter(Boolean);
  const boardParks = parks.map((park, index) => {
    const screen = toScreenFromBounds(boardBounds, park.x, park.y);
    return { ...park, sx: screen.x, sy: screen.y, key: park.code || `${park.x},${park.y},${index}` };
  });
  const boardAmrs = alignedAmrs.map((amr) => {
    const screen = toScreenFromBounds(boardBounds, amr.x, amr.y);
    return { ...amr, sx: screen.x, sy: screen.y };
  });

  const settings = widgets.find((item) => item.id === settingsId) || null;
  const settingsLabel = MONITOR_TOOLS.find((item) => item.kind === settings?.kind)?.label || "Setting";

  function patchSettings(patch) {
    if (!settings) return;
    onChange(widgets.map((item) => (item.id === settings.id ? { ...item, ...patch } : item)));
  }

  function closeSettings() {
    setSettingsId("");
    setImageBusy(false);
    setImageError("");
  }

  async function onPickMonitorImage(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !settings) return;
    setImageBusy(true);
    setImageError("");
    try {
      const data = await uploadMonitorImage(file);
      patchSettings({ imageSrc: data.url || "" });
    } catch (err) {
      setImageError(err.message || t("tool.imageFail"));
    } finally {
      setImageBusy(false);
    }
  }

  function setButtonOn(widget, on) {
    if (!running) return;
    const delayMode = widget.mode !== "latch";
    const prev = delayTimersRef.current.get(widget.id);
    if (prev) {
      clearTimeout(prev);
      delayTimersRef.current.delete(widget.id);
    }
    onStatus?.(widget.id, on);
    if (!on || !delayMode) return;
    const ms = Math.max(1000, Math.round((Number(widget.delaySec) || 1) * 1000));
    const timer = setTimeout(() => {
      delayTimersRef.current.delete(widget.id);
      onStatusRef.current?.(widget.id, false);
    }, ms);
    delayTimersRef.current.set(widget.id, timer);
  }

  async function runCommand(widget) {
    if (!running || !isCommandKind(widget.kind) || commandBusyId) return;
    setCommandBusyId(widget.id);
    try {
      await onCommand?.(widget);
    } finally {
      setCommandBusyId("");
    }
  }

  return (
    <div
      className={
        "blocks-layout monitor-layout" +
        (running ? " is-running" : "") +
        (canEdit ? " is-editing" : " is-locked-monitor") +
        (fullscreen ? " is-fullscreen" : "")
      }
    >
      {canEdit ? (
        <aside className="toolbox">
          <div className="cat-title">Tools</div>
          <div className="toolbox-order">{t("mon.toolboxHint")}</div>
          {MONITOR_TOOLS.map((item) => (
            <div
              key={item.kind}
              className="toolbox-item kind-io mon-tool"
              draggable={canEdit}
              onDragStart={(event) => {
                if (!canEdit) {
                  event.preventDefault();
                  return;
                }
                event.dataTransfer.setData("text/plain", item.kind);
                event.dataTransfer.effectAllowed = "copy";
              }}
            >
              <div className="mon-tool-head">
                <span className="mon-tool-icon" aria-hidden="true">
                  <ToolIcon kind={item.kind} />
                </span>
                <strong>{item.labelKey ? t(item.labelKey) : item.label}</strong>
              </div>
              <span>{t(item.hintKey)}</span>
            </div>
          ))}
        </aside>
      ) : null}

      <section
        className={"workspace canvas-viewport" + (panning ? " is-panning" : "")}
        ref={viewportRef}
        onDragOver={(event) => event.preventDefault()}
        onDrop={applyDrop}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onAuxClick={(event) => event.preventDefault()}
      >
        <div className="canvas-controls">
          <button className="btn btn-ghost canvas-btn" type="button" onClick={() => zoomBy(-ZOOM_STEP)}>
            −
          </button>
          <button
            className="btn btn-ghost canvas-btn zoom-label"
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 24, y: 24 });
            }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button className="btn btn-ghost canvas-btn" type="button" onClick={() => zoomBy(ZOOM_STEP)}>
            +
          </button>
        </div>
        <div className="canvas-hint">
          {running
            ? amrError
              ? `AMR: ${amrError}`
              : `Run · รถ ${boardAmrs.length} · จุดจอด ${parks.length} · อัปเดตทุก 1 วิ`
            : mapError
              ? `จุดจอด: ${mapError}`
              : locked
                ? "กดแก้ไขเพื่อจัดเครื่องมือ · กดเริ่ม run เพื่อเชื่อม RCS / IO / ตำแหน่งรถ"
                : "คลิกเลือก · ลากมุมเพื่อย่อ/ขยาย · ดับเบิลคลิกตั้งค่า · Delete เพื่อลบ · ยังไม่ยิง RCS จนกว่าจะกด run"}
        </div>
        <div
          className="canvas-surface"
          style={{
            transform: `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px) scale(${zoom})`,
            transformOrigin: "0 0",
          }}
        >
          <div className="mon-board" style={{ width: MAP_W, height: MAP_H }}>
            {boardParks.map((park) => (
              <div
                key={park.key}
                className="mon-park"
                style={{ left: park.sx, top: park.sy }}
                title={`${park.code || "จุด"} (${park.x}, ${park.y})`}
              >
                <span className="mon-park-dot" />
                {park.code ? <span className="mon-park-code">{park.code}</span> : null}
              </div>
            ))}
            {running
              ? boardAmrs.map((amr) => (
                    <div
                      key={amr.id}
                      className="mon-amr"
                      style={{ left: amr.sx, top: amr.sy }}
                      title={`${amr.name || amr.id} (${amr.x}, ${amr.y})`}
                    >
                      <img
                        className="mon-amr-icon"
                        src={agvIcon}
                        alt=""
                        style={{ transform: `rotate(${amr.theta}rad)` }}
                      />
                      <span className="mon-amr-name">{amr.name || amr.id}</span>
                    </div>
                  ))
              : null}
            {widgets.filter((widget) => widget.kind !== "map").map((widget) => (
              <div
                key={widget.id}
                data-widget-id={widget.id}
                className={
                  "mon-widget kind-" +
                  widget.kind +
                  (selectedId === widget.id || settingsId === widget.id ? " is-selected" : "") +
                  (running ? " is-live" : "")
                }
                style={widgetFrameStyle(widget, theme)}
                onPointerDown={(event) => startWidgetDrag(event, widget)}
                onDoubleClick={() => {
                  if (canEdit) setSettingsId(widget.id);
                }}
              >
                <WidgetBody
                  widget={widget}
                  running={running}
                  now={now}
                  ioStatus={ioStatus}
                  windows={windows}
                  programs={programs}
                  commandBusy={commandBusyId}
                  amrs={amrs}
                  onSetOn={(on) => setButtonOn(widget, on)}
                  onCommand={runCommand}
                />
                {canEdit && selectedId === widget.id ? (
                  <>
                    <span
                      className="mon-rotate-arm"
                      data-rotate-handle="1"
                      onPointerDown={(event) => startRotate(event, widget)}
                    />
                    {RESIZE_HANDLES.map((handle) => (
                      <span
                        key={handle}
                        className={"mon-handle mon-handle-" + handle}
                        data-resize-handle={handle}
                        onPointerDown={(event) => startResize(event, widget, handle)}
                      />
                    ))}
                  </>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </section>
      {settings && canEdit ? (
        <div className="confirm-overlay" onClick={closeSettings}>
          <div
            className="confirm-dialog mon-settings-dialog"
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <h3>ตั้งค่า · {settingsLabel}</h3>
            <p>ปรับค่าเครื่องมือที่เลือก</p>
            <div className="mon-props">
              {settings.kind === "lamp" || settings.kind === "numeric" ? (
                <>
                  <label className="mon-prop">
                    <span>แหล่งข้อมูล</span>
                    <select
                      value={
                        isProgramNumeric(settings)
                          ? "program"
                          : settings.mode === "window"
                            ? "window"
                            : "io"
                      }
                      onChange={(event) => {
                        const source = event.target.value;
                        if (source === "window") {
                          patchSettings({
                            mode: "window",
                            asProgram: false,
                            ip: "",
                            ioCode: "",
                            ioName: "",
                            windowName: settings.windowName || "",
                            name: settings.windowName || "",
                            on: false,
                          });
                          return;
                        }
                        if (source === "program") {
                          const programName =
                            String(settings.programName || "").trim() ||
                            String(settings.text || "").trim() ||
                            nextProgramName(widgets, settings.id);
                          patchSettings({
                            mode: "program",
                            asProgram: true,
                            ip: "",
                            ioCode: "",
                            ioName: "",
                            windowName: "",
                            name: programName,
                            programName,
                            on: false,
                          });
                          return;
                        }
                        patchSettings({
                          mode: "",
                          asProgram: false,
                          windowName: "",
                          name: settings.ioCode || "",
                          on: false,
                        });
                      }}
                    >
                      <option value="io">IO</option>
                      <option value="window">Window</option>
                      {settings.kind === "numeric" ? (
                        <option value="program">{t("tool.numericProgramOn")}</option>
                      ) : null}
                    </select>
                  </label>
                  {isProgramNumeric(settings) ? (
                    <>
                    <label className="mon-prop">
                      <span>{t("tool.numericProgramName")}</span>
                      <input
                        value={settings.programName || ""}
                        onChange={(event) =>
                          patchSettings({
                            programName: event.target.value,
                            name: event.target.value,
                          })
                        }
                        placeholder="Program"
                      />
                    </label>
                      <p className="mon-settings-empty">
                        สถานะปัจจุบัน:{" "}
                        {settings.programName
                          ? lampIsOn(settings, ioStatus, windows, programs)
                            ? "1 · ติด"
                            : "0 · ดับ"
                          : "ยังไม่ได้ตั้ง name"}
                      </p>
                    </>
                  ) : settings.mode === "window" ? (
                    <>
                      <label className="mon-prop">
                        <span>Window</span>
                        <select
                          value={settings.windowName || ""}
                          onChange={(event) => {
                            const windowName = event.target.value;
                            const row = windows.find((item) => item.window_name === windowName);
                            patchSettings({
                              mode: "window",
                              windowName,
                              name: windowName,
                              on: String(row?.status) === "3",
                            });
                          }}
                        >
                          <option value="">
                            {windows.length ? "เลือก window" : "ยังไม่มี window"}
                          </option>
                          {(settings.windowName && !windows.some((row) => row.window_name === settings.windowName)
                            ? [{ window_name: settings.windowName, status: "" }, ...windows]
                            : windows
                          ).map((row) => (
                            <option key={row.window_name} value={row.window_name}>
                              {row.window_name}
                              {row.status ? ` · status ${row.status}` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p className="mon-settings-empty">
                        สถานะปัจจุบัน:{" "}
                        {settings.windowName
                          ? lampIsOn(settings, ioStatus, windows, programs)
                            ? "3 · ติด"
                            : "1 · ดับ"
                          : "ยังไม่ได้เลือก window"}
                      </p>
                    </>
                  ) : (
                    <>
                  <label className="mon-prop">
                    <span>IP</span>
                    <select
                      value={settings.ip || ""}
                      onChange={(event) => {
                        const ip = event.target.value;
                        const still = iosForIp(ioStatus, ip).find((row) => row.ioCode === settings.ioCode);
                        patchSettings({
                          ip,
                          ioCode: still ? still.ioCode : "",
                          ioName: still ? still.name : "",
                          name: still ? still.ioCode : "",
                          on: false,
                        });
                      }}
                    >
                      <option value="">{uniqueIps(ioStatus).length ? "เลือก IP" : "ยังไม่มีข้อมูล IO"}</option>
                      {(settings.ip && !uniqueIps(ioStatus).includes(settings.ip)
                        ? [settings.ip, ...uniqueIps(ioStatus)]
                        : uniqueIps(ioStatus)
                      ).map((ip) => (
                        <option key={ip} value={ip}>
                          {ip}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mon-prop">
                    <span>IO (io_code · name)</span>
                    <select
                      value={settings.ioCode || ""}
                      disabled={!settings.ip}
                      onChange={(event) => {
                        const ioCode = event.target.value;
                        const row = iosForIp(ioStatus, settings.ip).find((item) => item.ioCode === ioCode);
                        patchSettings({
                          ioCode: row?.ioCode || ioCode,
                          ioName: row?.name || "",
                          name: row?.ioCode || ioCode,
                          on: Number(row?.status) === 1,
                        });
                      }}
                    >
                      <option value="">
                        {settings.ip
                          ? iosForIp(ioStatus, settings.ip).length
                            ? "เลือก io_code / name"
                            : "IP นี้ยังไม่มี IO"
                          : "เลือก IP ก่อน"}
                      </option>
                      {(settings.ioCode &&
                      !iosForIp(ioStatus, settings.ip).some((row) => row.ioCode === settings.ioCode)
                        ? [
                            { ioCode: settings.ioCode, name: settings.ioName || settings.ioCode },
                            ...iosForIp(ioStatus, settings.ip),
                          ]
                        : iosForIp(ioStatus, settings.ip)
                      ).map((row) => (
                        <option key={row.ioCode} value={row.ioCode}>
                          {ioOptionLabel(row)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="mon-settings-empty">
                    สถานะปัจจุบัน:{" "}
                    {settings.ip && (settings.ioCode || settings.ioName)
                      ? `${lampIsOn(settings, ioStatus, windows, programs) ? "1 · ติด" : "0 · ดับ"}`
                      : "ยังไม่ได้เลือก IO"}
                  </p>
                    </>
                  )}
                  {settings.kind === "numeric" ? (
                    <>
                      {isProgramNumeric(settings) ? null : (
                        <label className="mon-prop">
                          <span>{t("tool.numericLabel")}</span>
                          <input
                            value={settings.text || ""}
                            onChange={(event) => patchSettings({ text: event.target.value })}
                            placeholder="Count"
                          />
                        </label>
                      )}
                      <label className="mon-prop">
                        <span>{t("tool.numericCount")}</span>
                        <div className="mon-delay-row mon-count-row">
                          <input
                            type="number"
                            min="0"
                            value={Math.max(0, Math.round(Number(settings.count) || 0))}
                            onChange={(event) =>
                              patchSettings({ count: Math.max(0, Math.round(Number(event.target.value) || 0)) })
                            }
                          />
                          <button
                            className="btn btn-ghost"
                            type="button"
                            onClick={() => patchSettings({ count: 0, lastOn: false })}
                          >
                            {t("tool.numericReset")}
                          </button>
                        </div>
                      </label>
                      <p className="mon-settings-empty">{t("tool.numericHint")}</p>
                    </>
                  ) : null}
                </>
              ) : settings.kind === "button" ? (
                <>
                  <label className="mon-prop">
                    <span>Name</span>
                    <input
                      value={settings.name || ""}
                      onChange={(event) => patchSettings({ name: event.target.value })}
                      placeholder="BTN01"
                    />
                  </label>
                  <label className="mon-prop">
                    <span>Text</span>
                    <input
                      value={settings.text}
                      onChange={(event) => patchSettings({ text: event.target.value })}
                      placeholder="ข้อความบนปุ่ม"
                    />
                  </label>
                  <label className="mon-prop">
                    <span>ประเภทปุ่ม</span>
                    <select
                      value={settings.mode === "latch" ? "latch" : "momentary"}
                      onChange={(event) => patchSettings({ mode: event.target.value, on: false })}
                    >
                      <option value="momentary">ออนตาม delay</option>
                      <option value="latch">กดติดค้าง ON / OFF</option>
                    </select>
                  </label>
                  {settings.mode !== "latch" ? (
                    <label className="mon-prop">
                      <span>Delay time · {Math.max(1, Math.round(Number(settings.delaySec) || 1))} วินาที</span>
                      <div className="mon-delay-row">
                        <input
                          type="range"
                          min="1"
                          max="60"
                          value={Math.max(1, Math.round(Number(settings.delaySec) || 1))}
                          onChange={(event) => patchSettings({ delaySec: Number(event.target.value) || 1 })}
                        />
                        <input
                          type="number"
                          min="1"
                          max="60"
                          value={Math.max(1, Math.round(Number(settings.delaySec) || 1))}
                          onChange={(event) =>
                            patchSettings({
                              delaySec: Math.min(60, Math.max(1, Math.round(Number(event.target.value) || 1))),
                            })
                          }
                        />
                      </div>
                    </label>
                  ) : null}
                </>
              ) : settings.kind === "image" ? (
                <>
                  <label className="mon-prop">
                    <span>{t("tool.imageFile")}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      disabled={imageBusy}
                      onChange={onPickMonitorImage}
                    />
                  </label>
                  <label className="mon-prop">
                    <span>{t("tool.imageUrl")}</span>
                    <input
                      value={settings.imageSrc || ""}
                      onChange={(event) => patchSettings({ imageSrc: event.target.value.trim() })}
                      placeholder="https://..."
                    />
                  </label>
                  <label className="mon-prop">
                    <span>{t("tool.imageFit")}</span>
                    <select
                      value={settings.mode === "cover" ? "cover" : "contain"}
                      onChange={(event) => patchSettings({ mode: event.target.value })}
                    >
                      <option value="contain">{t("tool.imageContain")}</option>
                      <option value="cover">{t("tool.imageCover")}</option>
                    </select>
                  </label>
                  {imageBusy ? <p className="mon-settings-empty">{t("tool.imageUploading")}</p> : null}
                  {imageError ? <p className="mon-settings-empty">{imageError}</p> : null}
                </>
              ) : isCommandKind(settings.kind) || settings.kind === "battery" ? (
                <>
                  <label className="mon-prop">
                    <span>{settings.kind === "battery" ? "ข้อความตอนรอ run" : "ข้อความปุ่ม"}</span>
                    <input
                      value={settings.text}
                      onChange={(event) => patchSettings({ text: event.target.value })}
                    />
                  </label>
                  <label className="mon-prop">
                    <span>{t("field.amr")}</span>
                    <input
                      value={settings.amrId || "1"}
                      onChange={(event) => patchSettings({ amrId: event.target.value.trim() || "1" })}
                    />
                  </label>
                  {settings.kind === "battery" ? (
                    <p className="mon-settings-empty">ใช้ GET /amr/onlineAmr ชุดเดียวกับไอคอนรถบน mon-board ไม่ยิงซ้ำ</p>
                  ) : null}
                </>
              ) : settings.kind === "line" ? null : (
                <label className="mon-prop">
                  <span>ข้อความ</span>
                  <input
                    value={settings.text}
                    onChange={(event) => patchSettings({ text: event.target.value })}
                  />
                </label>
              )}
              <div className="mon-shape-editor">
                <div className="cat-title">Shape Editor</div>
                <label className="mon-prop">
                  <span>รูปทรง</span>
                  <select
                    value={settings.shape || defaultShape(settings.kind)}
                    onChange={(event) => patchSettings({ shape: event.target.value })}
                  >
                    <option value="rect">สี่เหลี่ยม</option>
                    <option value="round">มุมโค้ง</option>
                    <option value="ellipse">วงรี / วงกลม</option>
                  </select>
                </label>
                {settings.shape !== "ellipse" && settings.shape !== "rect" ? (
                  <label className="mon-prop">
                    <span>มุมโค้ง</span>
                    <input
                      type="number"
                      min="0"
                      max="80"
                      value={settings.radius ?? 8}
                      onChange={(event) => patchSettings({ radius: Number(event.target.value) || 0 })}
                    />
                  </label>
                ) : null}
                <label className="mon-prop">
                  <span>หมุน (องศา)</span>
                  <input
                    type="number"
                    min="-180"
                    max="180"
                    value={settings.rotation || 0}
                    onChange={(event) => patchSettings({ rotation: wrapRotation(event.target.value) })}
                  />
                </label>
                <div className="mon-shape-size">
                  <label className="mon-prop">
                    <span>กว้าง</span>
                    <input
                      type="number"
                      min={minSize(settings.kind).w}
                      value={settings.w}
                      onChange={(event) =>
                        patchSettings({ w: Math.max(minSize(settings.kind).w, Number(event.target.value) || 0) })
                      }
                    />
                  </label>
                  <label className="mon-prop">
                    <span>สูง</span>
                    <input
                      type="number"
                      min={minSize(settings.kind).h}
                      value={settings.h}
                      onChange={(event) =>
                        patchSettings({ h: Math.max(minSize(settings.kind).h, Number(event.target.value) || 0) })
                      }
                    />
                  </label>
                </div>
                <div className="mon-shape-size">
                  <label className="mon-prop">
                    <span>สีพื้นหลัง</span>
                    <div className="mon-color-row">
                      <input
                        type="color"
                        value={toColorInput(settings.fillColor, toColorInput(defaultFillColor(settings.kind), "#12353a"))}
                        onChange={(event) => patchSettings({ fillColor: event.target.value })}
                      />
                      <input
                        value={settings.fillColor || defaultFillColor(settings.kind)}
                        onChange={(event) => patchSettings({ fillColor: event.target.value })}
                        placeholder="transparent"
                      />
                    </div>
                  </label>
                  <label className="mon-prop">
                    <span>สีขอบ</span>
                    <div className="mon-color-row">
                      <input
                        type="color"
                        value={toColorInput(settings.borderColor, toColorInput(defaultBorderColor(settings.kind), "#5eead4"))}
                        onChange={(event) => patchSettings({ borderColor: event.target.value })}
                      />
                      <input
                        value={settings.borderColor || defaultBorderColor(settings.kind)}
                        onChange={(event) => patchSettings({ borderColor: event.target.value })}
                        placeholder="transparent"
                      />
                    </div>
                  </label>
                </div>
                <label className="mon-prop">
                  <span>สีตัวอักษร (front)</span>
                  <div className="mon-color-row">
                    <input
                      type="color"
                      value={toColorInput(settings.frontColor, toColorInput(defaultFrontColor(settings.kind), "#e8eef7"))}
                      onChange={(event) => patchSettings({ frontColor: event.target.value })}
                    />
                    <input
                      value={settings.frontColor || defaultFrontColor(settings.kind)}
                      onChange={(event) => patchSettings({ frontColor: event.target.value })}
                      placeholder="#e8eef7"
                    />
                  </div>
                </label>
              </div>
            </div>
            <div className="mon-settings-actions">
              <button
                className="btn btn-danger"
                type="button"
                onClick={() => {
                  onChange(widgets.filter((item) => item.id !== settings.id));
                  setSelectedId("");
                  closeSettings();
                }}
              >
                ลบ
              </button>
              <button className="btn btn-primary" type="button" onClick={closeSettings}>
                บันทึก
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
