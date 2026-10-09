import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getMapParks, getMapPoints, getOnlineAmr } from "@/services/mapService.js";
import { listMonitorPrograms, listMonitorWindows, listMonitorConWindowStatus, setMonitorAutoStatus, listMonitorImages, uploadMonitorImage, deleteMonitorImage } from "@/services/monitorService.js";
import { listStatusIo } from "@/services/iotService.js";
import { useSite } from "@/hooks/useSite.js";
import { startPoll } from "@/utils/poll.js";
import { newId } from "@/utils/id.js";
import agvIcon from "@/assets/icons/agv_2.png";
import { usePrefs } from "@/hooks/usePrefs.js";
import { CanvasControls } from "@/components/CanvasControls.jsx";
import { normalizeAmrStatus, normalizeLoadStatus } from "@aitech/shared";

const DEFAULT_BOARD = { w: 960, h: 640, custom: false, showPointLabels: true };
const MIN_BOARD = { w: 480, h: 320 };
const MAX_BOARD = { w: 4000, h: 3000 };
const MAP_PAD = 64;
const AUTO_LONG_SIDE = 1400;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;
const PASTE_OFFSET = 24;
const HIDDEN_REVEAL_MS = 2000;

function clampBoard(input = {}, fallback = DEFAULT_BOARD) {
  const w = Math.round(Number(input?.w));
  const h = Math.round(Number(input?.h));
  return {
    w: Number.isFinite(w) ? Math.min(MAX_BOARD.w, Math.max(MIN_BOARD.w, w)) : fallback.w,
    h: Number.isFinite(h) ? Math.min(MAX_BOARD.h, Math.max(MIN_BOARD.h, h)) : fallback.h,
    custom: Boolean(input?.custom),
    showPointLabels: input?.showPointLabels !== false && input?.show_point_labels !== false,
  };
}

function isParkPoint(point) {
  const blob = `${point?.type ?? ""} ${point?.typeName ?? ""}`.toLowerCase();
  if (/park|parking|停靠|停泊|dock/.test(blob)) return true;
  const n = Number(point?.type);
  return n === 2 || n === 3;
}

export const MONITOR_TOOLS = [
  { kind: "lamp", label: "Lamp", hintKey: "tool.lamp" },
  { kind: "wordlamp", label: "Word lamp", hintKey: "tool.lamp" },
  { kind: "text", label: "Text", hintKey: "tool.text" },
  { kind: "numeric", label: "Numeric", hintKey: "tool.numeric" },
  { kind: "image", label: "Image", hintKey: "tool.image" },
  { kind: "button", label: "Button", hintKey: "tool.button" },
  { kind: "amrmonitor", label: "AMR monitor", hintKey: "tool.battery" },
  { kind: "datetime", label: "Date time", hintKey: "tool.datetime" },
  { kind: "battery", label: "Battery", hintKey: "tool.battery" },
  { kind: "pause", labelKey: "tool.pause", hintKey: "tool.pauseHint" },
  { kind: "resume", labelKey: "tool.resume", hintKey: "tool.resumeHint" },
  { kind: "cancel", labelKey: "tool.cancel", hintKey: "tool.cancelHint" },
  { kind: "startstop", labelKey: "tool.startstop", hintKey: "tool.startstopHint" },
];

export const DRAW_TOOLS = [
  { kind: "pen", labelKey: "tool.pen", hintKey: "tool.penHint" },
  { kind: "rect", labelKey: "tool.rect", hintKey: "tool.shapeHint" },
  { kind: "ellipse", labelKey: "tool.ellipse", hintKey: "tool.shapeHint" },
  { kind: "arrow", labelKey: "tool.arrow", hintKey: "tool.markupHint" },
  { kind: "note", labelKey: "tool.note", hintKey: "tool.noteHint" },
];

const ALL_MONITOR_TOOLS = [...MONITOR_TOOLS, ...DRAW_TOOLS];

function isDrawKind(kind) {
  return kind === "pen" || kind === "rect" || kind === "ellipse" || kind === "arrow" || kind === "note";
}

function findMonitorTool(kind) {
  return ALL_MONITOR_TOOLS.find((item) => item.kind === kind);
}

const SIZES = {
  lamp: { w: 44, h: 44 },
  wordlamp: { w: 72, h: 72 },
  text: { w: 148, h: 28 },
  numeric: { w: 140, h: 56 },
  image: { w: 168, h: 120 },
  button: { w: 120, h: 40 },
  amrmonitor: { w: 220, h: 140 },
  datetime: { w: 112, h: 54 },
  battery: { w: 132, h: 40 },
  line: { w: 180, h: 4 },
  pause: { w: 120, h: 40 },
  resume: { w: 120, h: 40 },
  cancel: { w: 120, h: 40 },
  startstop: { w: 120, h: 40 },
  pen: { w: 120, h: 80 },
  rect: { w: 140, h: 90 },
  ellipse: { w: 120, h: 80 },
  arrow: { w: 160, h: 36 },
  note: { w: 160, h: 72 },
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
  startstop: "Start / Stop",
  note: "Note",
};

function commandLabel(widget, t) {
  const key = `tool.${widget.kind}`;
  const text = String(widget.text || "").trim();
  const known = {
    pause: ["หยุดรถ", "Pause vehicle"],
    resume: ["ทำงานต่อ", "Resume"],
    cancel: ["ยกเลิกงาน", "Cancel"],
  };
  if (!text || (known[widget.kind] || []).includes(text)) return t(key);
  return text;
}

function isCommandKind(kind) {
  return kind === "pause" || kind === "resume" || kind === "cancel";
}

function isStartStopKind(kind) {
  return kind === "startstop";
}

function usesIconLibrary(kind) {
  return kind === "button" || kind === "wordlamp" || kind === "image" || isCommandKind(kind) || isStartStopKind(kind);
}

function IconLibraryFields({ imageSrc, onOpen, onClear, t }) {
  return (
    <>
      <button className="btn btn-ghost mon-icon-library-open" type="button" onClick={onOpen}>
        {t("mon.pickLibrary")}
      </button>
      {imageSrc ? (
        <div className="mon-button-icon-pick">
          <img src={imageSrc} alt="" />
          <button className="btn btn-ghost" type="button" onClick={onClear}>
            {t("mon.clearIcon")}
          </button>
        </div>
      ) : (
        <p className="mon-settings-empty">{t("mon.noIcon")}</p>
      )}
    </>
  );
}

function needsAmrId(kind) {
  return isCommandKind(kind) || kind === "battery" || kind === "amrmonitor";
}

function amrIdOf(amr) {
  return String(amr?.id ?? amr?.amrId ?? "").trim();
}

function amrCatalogOptions(catalog, current) {
  const options = [];
  const seen = new Set();
  for (const amr of Array.isArray(catalog) ? catalog : []) {
    const id = amrIdOf(amr);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = String(amr?.name || amr?.amrName || "").trim();
    options.push({ id, label: name && name !== id ? `${id} · ${name}` : id });
  }
  options.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: "base" }));
  const keep = String(current || "").trim();
  if (keep && !seen.has(keep)) options.unshift({ id: keep, label: keep });
  return options;
}

function AmrIdSelect({ value, catalog, allowEmpty = false, pickLabel, emptyLabel, onPick }) {
  const current = String(value || "").trim();
  const options = amrCatalogOptions(catalog, current);
  const hasCatalog = (Array.isArray(catalog) ? catalog : []).some((amr) => amrIdOf(amr));
  const blankLabel = hasCatalog ? pickLabel : emptyLabel;
  return (
    <select value={current} onChange={(event) => onPick(event.target.value.trim())}>
      {allowEmpty || !current ? <option value="">{blankLabel}</option> : null}
      {options.map((item) => (
        <option key={item.id} value={item.id}>
          {item.label}
        </option>
      ))}
    </select>
  );
}

const AMR_MONITOR_FIELD_OPTIONS = [
  { key: "amrId", label: "AMR ID" },
  { key: "amrName", label: "Name" },
  { key: "status", label: "Status" },
  { key: "positionName", label: "Position" },
  { key: "loadStatus", label: "Lift / Load" },
  { key: "batteryPercentile", label: "Battery" },
  { key: "taskChainId", label: "Task chain" },
  { key: "x", label: "X" },
  { key: "y", label: "Y" },
  { key: "theta", label: "Theta" },
];

function windowStatusLabel(status) {
  const value = String(status || "").trim();
  if (value === "3") return "Running";
  if (value === "1") return "Ready";
  return value || "—";
}

function amrMonitorValueClass(key, value) {
  const text = String(value || "").trim().toUpperCase();
  if (!text || text === "—") return "";
  if (key === "status") {
    if (/ERROR|FAULT|ALARM|ESTOP|E-STOP|EMERGENCY/.test(text)) return "is-bad";
    if (/RUN|MOVE|WORKING|BUSY|CHARGE/.test(text)) return "is-run";
    if (/IDLE|READY|WAIT|STOP/.test(text)) return "is-ok";
  }
  if (key === "loadStatus") {
    if (text === "FULL" || text === "LOADED") return "is-full";
    if (text === "EMPTY") return "is-empty";
    if (text === "HALF") return "is-half";
  }
  return "";
}

function wordLampImage(widget) {
  const code = String(widget?.wordStatus ?? "0").trim() || "0";
  const map = Array.isArray(widget?.pictureMap) ? widget.pictureMap : [];
  const hit = map.find((row) => String(row.code) === code);
  return { code, imageSrc: String(hit?.imageSrc || "").trim(), name: hit?.name || code };
}

function isButtonOn(widget) {
  const value = widget?.on;
  return value === true || value === 1 || value === "1";
}

function hiddenByButtons(widgets, running) {
  const set = new Set();
  if (!running) return set;
  for (const widget of widgets || []) {
    if (widget.kind !== "button" || widget.mode !== "hidden") continue;
    if (isButtonOn(widget)) continue;
    for (const id of widget.hideIds || []) {
      if (id && id !== widget.id) set.add(String(id));
    }
  }
  return set;
}

function revealingNow(revealUntil, id) {
  return (revealUntil.get(id) || 0) > Date.now();
}

function isTypingField(event) {
  return Boolean(event.target?.closest?.("input, textarea, select, [contenteditable='true']"));
}

function isModLetter(event, letter) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  const want = String(letter || "").toLowerCase();
  const code = String(event.code || "").toLowerCase();
  if (code === `key${want}`) return true;
  return String(event.key || "").toLowerCase() === want;
}

const RESIZE_HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

function minSize(kind) {
  if (kind === "pen" || kind === "arrow") return { w: 16, h: 16 };
  if (kind === "rect" || kind === "ellipse" || kind === "note") return { w: 24, h: 24 };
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
  return kind === "button" || isCommandKind(kind) || isStartStopKind(kind) || kind === "battery" || kind === "numeric";
}

function defaultFillColor(kind, theme = currentTheme()) {
  if (hasDarkFill(kind)) return theme === "light" ? "#4d55f3" : "#12353a";
  if (kind === "line") return theme === "light" ? "#8e96ff" : "#94a3b8";
  if (kind === "note") return theme === "light" ? "#fff3bf" : "#3d3420";
  if (kind === "rect" || kind === "ellipse") return theme === "light" ? "rgba(77, 85, 243, 0.12)" : "rgba(94, 234, 212, 0.12)";
  return "transparent";
}

function defaultBorderColor(kind, theme = currentTheme()) {
  if (hasDarkFill(kind)) return theme === "light" ? "#3b43e0" : "#5eead4";
  if (kind === "line" || kind === "pen" || kind === "arrow") return "transparent";
  if (kind === "rect" || kind === "ellipse" || kind === "note") return theme === "light" ? "#4d55f3" : "#5eead4";
  if (kind === "lamp" || kind === "image") return theme === "light" ? "#8e96ff" : "#64748b";
  return "transparent";
}

function defaultFrontColor(kind, theme = currentTheme()) {
  if (kind === "line" || isDrawKind(kind)) return theme === "light" ? "#4d55f3" : "#5eead4";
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

function widgetBox(item) {
  return {
    id: item.id,
    x: Number(item.x) || 0,
    y: Number(item.y) || 0,
    w: Math.max(1, Number(item.w) || 1),
    h: Math.max(1, Number(item.h) || 1),
  };
}

function bringWidgetsToFront(list, ids) {
  const idSet = new Set(ids);
  const rest = list.filter((item) => !idSet.has(item.id));
  const selected = list.filter((item) => idSet.has(item.id));
  return [...rest, ...selected];
}

function sendWidgetsToBack(list, ids) {
  const idSet = new Set(ids);
  const rest = list.filter((item) => !idSet.has(item.id));
  const selected = list.filter((item) => idSet.has(item.id));
  return [...selected, ...rest];
}

function alignWidgets(list, ids, mode) {
  const selected = list.filter((item) => ids.includes(item.id)).map(widgetBox);
  if (selected.length < 2) return list;
  const minX = Math.min(...selected.map((item) => item.x));
  const minY = Math.min(...selected.map((item) => item.y));
  const maxR = Math.max(...selected.map((item) => item.x + item.w));
  const maxB = Math.max(...selected.map((item) => item.y + item.h));
  const midX = (minX + maxR) / 2;
  const midY = (minY + maxB) / 2;
  const patch = {};
  for (const item of selected) {
    if (mode === "left") patch[item.id] = { x: Math.round(minX) };
    else if (mode === "center") patch[item.id] = { x: Math.round(midX - item.w / 2) };
    else if (mode === "right") patch[item.id] = { x: Math.round(maxR - item.w) };
    else if (mode === "top") patch[item.id] = { y: Math.round(minY) };
    else if (mode === "middle") patch[item.id] = { y: Math.round(midY - item.h / 2) };
    else if (mode === "bottom") patch[item.id] = { y: Math.round(maxB - item.h) };
  }
  return list.map((item) => (patch[item.id] ? { ...item, ...patch[item.id] } : item));
}

function distributeWidgets(list, ids, axis) {
  const selected = list.filter((item) => ids.includes(item.id)).map(widgetBox);
  if (selected.length < 3) return list;
  const patch = {};
  if (axis === "h") {
    selected.sort((a, b) => a.x - b.x);
    const first = selected[0];
    const last = selected[selected.length - 1];
    const span = last.x + last.w - first.x;
    const total = selected.reduce((sum, item) => sum + item.w, 0);
    const gap = (span - total) / (selected.length - 1);
    let x = first.x;
    for (const item of selected) {
      patch[item.id] = { x: Math.round(x) };
      x += item.w + gap;
    }
  } else {
    selected.sort((a, b) => a.y - b.y);
    const first = selected[0];
    const last = selected[selected.length - 1];
    const span = last.y + last.h - first.y;
    const total = selected.reduce((sum, item) => sum + item.h, 0);
    const gap = (span - total) / (selected.length - 1);
    let y = first.y;
    for (const item of selected) {
      patch[item.id] = { y: Math.round(y) };
      y += item.h + gap;
    }
  }
  return list.map((item) => (patch[item.id] ? { ...item, ...patch[item.id] } : item));
}

function widgetFrameStyle(widget, theme = currentTheme()) {
  const shape = widget.shape || defaultShape(widget.kind);
  const radius = shape === "ellipse" ? 999 : shape === "rect" ? 0 : Number(widget.radius) || 8;
  const fill = widget.fillColor || defaultFillColor(widget.kind, theme);
  const border = widget.borderColor || defaultBorderColor(widget.kind, theme);
  const strokeOnly = widget.kind === "pen" || widget.kind === "arrow";
  return {
    left: widget.x,
    top: widget.y,
    width: widget.w,
    height: widget.h,
    borderRadius: shape === "ellipse" ? "50%" : radius,
    transform: widget.rotation ? `rotate(${widget.rotation}deg)` : undefined,
    background: strokeOnly ? "transparent" : fill,
    border: strokeOnly || border === "transparent" ? "1px solid transparent" : `1px solid ${border}`,
    color: readableFrontColor(widget.frontColor, fill, widget.kind, theme),
    boxSizing: "border-box",
    overflow: widget.kind === "image" || widget.kind === "pen" || widget.kind === "arrow" ? "visible" : widget.kind === "note" ? "hidden" : undefined,
  };
}

function liveStartStopFrame(widget, running, windows) {
  if (!isStartStopKind(widget.kind) || !running) return widget;
  if (autoRunOn(windows)) {
    return { ...widget, fillColor: "#dc2626", borderColor: "#b91c1c", frontColor: "#ffffff" };
  }
  return { ...widget, fillColor: "#16a34a", borderColor: "#15803d", frontColor: "#ffffff" };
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
  if (kind === "startstop") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M6 6.5v11L13 12 6 6.5z" fill="currentColor" stroke="none" />
        <rect x="15" y="6.5" width="3.2" height="11" rx="0.7" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "pen") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 20l4.2-1.1L19 8.1 15.9 5 5.1 15.8 4 20z" />
        <path d="M13.8 7.1l3.1 3.1" />
      </svg>
    );
  }
  if (kind === "rect") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="4" y="6" width="16" height="12" rx="1" />
      </svg>
    );
  }
  if (kind === "ellipse") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <ellipse cx="12" cy="12" rx="8" ry="5.5" />
      </svg>
    );
  }
  if (kind === "arrow") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 12h13" />
        <path d="M13 7l5 5-5 5" />
      </svg>
    );
  }
  if (kind === "note") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M7 4h8l5 5v11H7z" />
        <path d="M15 4v5h5M9 13h8M9 17h6" />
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
  if (kind === "lamp" || kind === "ellipse") return "ellipse";
  if (kind === "line" || kind === "rect" || kind === "arrow" || kind === "pen" || kind === "note") return "rect";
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
  if (widget?.mode === "position") return false;
  if (widget?.kind === "lamp") return widget.mode === "window";
  return widget?.kind === "numeric" && (widget.mode === "window" || String(widget.windowName || "").trim());
}

function isPositionBind(widget) {
  if (isProgramNumeric(widget)) return false;
  return (widget?.kind === "lamp" || widget?.kind === "numeric") && (widget.mode === "position" || String(widget.positionName || "").trim());
}

function matchWindowRow(widget, windows) {
  const name = String(widget?.windowName || "").trim().toLowerCase();
  if (!name) return null;
  return (Array.isArray(windows) ? windows : []).find(
    (row) => String(row.window_name || "").trim().toLowerCase() === name
  );
}

function amrAtPosition(widget, amrs = []) {
  const want = String(widget?.positionName || "").trim().toLowerCase();
  if (!want) return false;
  const amr = pickAmr(amrs, widget?.amrId);
  if (!amr) return false;
  return String(amr.positionName || "").trim().toLowerCase() === want;
}

function autoRunOn(windows) {
  return (Array.isArray(windows) ? windows : []).some((row) => String(row.status) === "3");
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

function isLampWindowBind(widget) {
  return widget?.kind === "lamp" && widget?.mode === "window";
}

function hiddenInnerButtonIds(widgets, hiddenButtonId) {
  const want = String(hiddenButtonId || "").trim();
  if (!want) return [];
  const hidden = (widgets || []).find(
    (item) => item.id === want && item.kind === "button" && item.mode === "hidden"
  );
  if (!hidden) return [];
  const inner = new Set();
  for (const id of hidden.hideIds || []) {
    const key = String(id || "").trim();
    if (!key || key === hidden.id) continue;
    const node = (widgets || []).find((item) => item.id === key);
    if (!node) continue;
    if (node.kind === "button" || isCommandKind(node.kind) || isStartStopKind(node.kind)) inner.add(key);
  }
  return [...inner];
}

function idsLockedByWindowLamps(widgets, running, ioStatus, windows, programs, amrs, conWindowRows) {
  const locked = new Set();
  if (!running) return locked;
  for (const lamp of widgets || []) {
    const hid = String(lamp.hiddenButtonId || "").trim();
    if (!isLampWindowBind(lamp) || !hid) continue;
    if (!lampIsOn(lamp, ioStatus, windows, programs, amrs, conWindowRows)) continue;
    locked.add(hid);
    for (const id of hiddenInnerButtonIds(widgets, hid)) locked.add(id);
  }
  return locked;
}

function amrIdsFromRows(rows) {
  return [...new Set((Array.isArray(rows) ? rows : []).map((row) => String(row.amrId || "").trim()).filter(Boolean))];
}

function lampOnFromAmrStatus(widget, conWindowRows = []) {
  const amrId = String(widget?.amrId || "").trim();
  if (!amrId) return false;
  return (Array.isArray(conWindowRows) ? conWindowRows : []).some(
    (row) => String(row.amrId || "").trim() === amrId && String(row.status) === "3"
  );
}

function lampIsOn(widget, ioStatus, windows = [], programs = [], amrs = [], conWindowRows = []) {
  if (isProgramNumeric(widget)) {
    const hit = matchProgramRow(widget, programs);
    if (hit) return String(hit.status) === "1";
    return Boolean(widget.on);
  }
  if (isPositionBind(widget)) {
    return amrAtPosition(widget, amrs);
  }
  if (isLampWindowBind(widget)) {
    return lampOnFromAmrStatus(widget, conWindowRows);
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
    imageName: "",
    count: kind === "numeric" ? 0 : 0,
    lastOn: false,
    asProgram: false,
    programName: "",
    mode: kind === "button" ? "momentary" : kind === "image" ? "contain" : "",
    dateFormat: kind === "datetime" ? "stack" : "",
    delaySec: kind === "button" ? 1 : 0,
    windowName: "",
    positionName: "",
    checkLift: false,
    checkLiftStatus: "EMPTY",
    hideIds: [],
    setWordId: "",
    setValue: "",
    hiddenButtonId: "",
    pictureMap:
      kind === "wordlamp"
        ? [
            { code: "0", imageSrc: "", name: "0" },
            { code: "1", imageSrc: "", name: "1" },
          ]
        : [],
    monitorFields:
      kind === "amrmonitor" ? ["amrName", "status", "positionName", "loadStatus"] : [],
    showWindowStatus: kind === "amrmonitor",
    wordStatus: kind === "wordlamp" ? "0" : "",
    ip: "",
    ioCode: "",
    ioName: "",
    on: false,
    shape: defaultShape(kind),
    rotation: 0,
    radius: kind === "line" ? 99 : kind === "button" || kind === "numeric" || isStartStopKind(kind) || needsAmrId(kind) ? 8 : 6,
    fillColor: defaultFillColor(kind),
    borderColor: defaultBorderColor(kind),
    frontColor: defaultFrontColor(kind),
    amrId: needsAmrId(kind) ? "1" : "",
    points: [],
    strokeWidth: isDrawKind(kind) ? 3 : 0,
  };
}

function pointsToBox(points, pad = 8) {
  const list = (points || []).filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (!list.length) return null;
  const xs = list.map((point) => point.x);
  const ys = list.map((point) => point.y);
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const maxX = Math.max(...xs) + pad;
  const maxY = Math.max(...ys) + pad;
  const w = Math.max(8, maxX - minX);
  const h = Math.max(8, maxY - minY);
  return {
    x: minX,
    y: minY,
    w,
    h,
    points: list.map((point) => ({ x: (point.x - minX) / w, y: (point.y - minY) / h })),
  };
}

function boxFromDrag(x0, y0, x1, y1) {
  const x = Math.min(x0, x1);
  const y = Math.min(y0, y1);
  return { x, y, w: Math.max(8, Math.abs(x1 - x0)), h: Math.max(8, Math.abs(y1 - y0)) };
}

function drawPathD(points) {
  return (points || [])
    .map((point, index) => `${index ? "L" : "M"} ${(Number(point.x) || 0) * 100} ${(Number(point.y) || 0) * 100}`)
    .join(" ");
}

function DrawPreview({ preview }) {
  if (!preview) return null;
  if (preview.kind === "pen") {
    const d = (preview.points || [])
      .map((point, index) => `${index ? "L" : "M"} ${point.x} ${point.y}`)
      .join(" ");
    return (
      <svg className="mon-draw-preview-layer" aria-hidden="true">
        {d ? (
          <path d={d} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        ) : null}
      </svg>
    );
  }
  if (preview.kind === "arrow") {
    return (
      <svg className="mon-draw-preview-layer" aria-hidden="true">
        <defs>
          <marker id="mon-draw-preview-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0L10 5 0 10z" fill="currentColor" />
          </marker>
        </defs>
        <line
          x1={preview.x0}
          y1={preview.y0}
          x2={preview.x1}
          y2={preview.y1}
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          markerEnd="url(#mon-draw-preview-arrow)"
        />
      </svg>
    );
  }
  const x = Math.min(preview.x0, preview.x1);
  const y = Math.min(preview.y0, preview.y1);
  const w = Math.max(1, Math.abs(preview.x1 - preview.x0));
  const h = Math.max(1, Math.abs(preview.y1 - preview.y0));
  return (
    <svg className="mon-draw-preview-layer" aria-hidden="true">
      {preview.kind === "ellipse" ? (
        <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} fill="rgba(94,234,212,0.12)" stroke="currentColor" strokeWidth="2" />
      ) : (
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={preview.kind === "note" ? 6 : 0}
          fill="rgba(94,234,212,0.12)"
          stroke="currentColor"
          strokeWidth="2"
        />
      )}
    </svg>
  );
}

function typicalMag(points) {
  const mags = (points || [])
    .map((point) => Math.max(Math.abs(Number(point.x)), Math.abs(Number(point.y))))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (!mags.length) return 0;
  return mags[Math.floor(mags.length / 2)];
}

function routePointOf(item) {
  if (!item || typeof item !== "object") return null;
  const pose = item.pose || item.coordinate || item.position || item;
  const x = Number(pose.x ?? pose.X ?? item.x ?? item.X ?? item.posX);
  const y = Number(pose.y ?? pose.Y ?? item.y ?? item.Y ?? item.posY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function collectRoutePoints(raw) {
  if (raw == null) return [];
  let data = raw;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return [];
    }
  }
  const found = [];
  function take(list) {
    if (!Array.isArray(list)) return false;
    const points = [];
    for (const item of list) {
      const point = routePointOf(item);
      if (point) points.push(point);
    }
    if (!points.length) return false;
    found.push(...points);
    return true;
  }
  if (take(data)) return found;
  if (!data || typeof data !== "object") return [];
  for (const key of ["points", "route", "path", "list", "coordinates", "poses", "vertexes", "nodes", "unFinishRoute"]) {
    if (take(data[key])) return found;
  }
  for (const value of Object.values(data)) {
    if (take(value)) return found;
  }
  return found;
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

function toScreenFromBounds(bounds, x, y, mapW, mapH) {
  if (!bounds) return { x: mapW / 2, y: mapH / 2 };
  let { minX, maxX, minY, maxY } = bounds;
  if (minX === maxX) {
    minX -= 1;
    maxX += 1;
  }
  if (minY === maxY) {
    minY -= 1;
    maxY += 1;
  }
  const scale = Math.min((mapW - MAP_PAD * 2) / (maxX - minX), (mapH - MAP_PAD * 2) / (maxY - minY));
  return {
    x: MAP_PAD + (x - minX) * scale,
    y: mapH - MAP_PAD - (y - minY) * scale,
  };
}

function boardSizeForBounds(bounds, fallback = DEFAULT_BOARD) {
  if (!bounds) return { w: fallback.w, h: fallback.h, custom: false, showPointLabels: fallback.showPointLabels !== false };
  const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-6, bounds.maxY - bounds.minY);
  const aspect = spanX / spanY;
  if (aspect >= 1) {
    return clampBoard({
      w: AUTO_LONG_SIDE,
      h: Math.round(AUTO_LONG_SIDE / aspect),
      custom: false,
      showPointLabels: fallback.showPointLabels !== false,
    });
  }
  return clampBoard({
    w: Math.round(AUTO_LONG_SIDE * aspect),
    h: AUTO_LONG_SIDE,
    custom: false,
    showPointLabels: fallback.showPointLabels !== false,
  });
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

const DATE_FORMATS = [
  { id: "stack", label: "hh:mm และ dd/mm/yy", pattern: "HH:mm\ndd/MM/yy" },
  { id: "hms", label: "hh:mm:ss", pattern: "HH:mm:ss" },
  { id: "hm", label: "hh:mm", pattern: "HH:mm" },
  { id: "dmy", label: "dd/mm/yy", pattern: "dd/MM/yy" },
  { id: "dmy4", label: "dd/mm/yyyy", pattern: "dd/MM/yyyy" },
  { id: "hm_dmy", label: "hh:mm dd/mm/yy", pattern: "HH:mm dd/MM/yy" },
  { id: "hms_dmy", label: "hh:mm:ss dd/mm/yy", pattern: "HH:mm:ss dd/MM/yy" },
  { id: "dmy_hm", label: "dd/mm/yy hh:mm", pattern: "dd/MM/yy HH:mm" },
  { id: "dmy_hms", label: "dd/mm/yy hh:mm:ss", pattern: "dd/MM/yy HH:mm:ss" },
  { id: "hms_dmy4", label: "hh:mm:ss dd/mm/yyyy", pattern: "HH:mm:ss dd/MM/yyyy" },
];

function dateFormatOf(id) {
  return DATE_FORMATS.find((item) => item.id === id) || DATE_FORMATS[0];
}

function formatDatePattern(date, pattern) {
  const d = date instanceof Date ? date : new Date();
  const map = {
    yyyy: String(d.getFullYear()),
    yy: pad2(d.getFullYear() % 100),
    MM: pad2(d.getMonth() + 1),
    dd: pad2(d.getDate()),
    HH: pad2(d.getHours()),
    mm: pad2(d.getMinutes()),
    ss: pad2(d.getSeconds()),
  };
  return String(pattern || "").replace(/yyyy|yy|MM|dd|HH|mm|ss/g, (token) => map[token] || token);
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

function ButtonLockPop({ show, label }) {
  if (!show || !label) return null;
  return (
    <span className="mon-lock-pop" aria-hidden="true">
      <span className="mon-lock-pop-icon" />
      {label}
    </span>
  );
}

function WidgetBody({
  widget,
  running,
  now,
  onSetOn,
  onCommand,
  ioStatus,
  commandBusy,
  amrs,
  windows,
  programs,
  conWindowRows = [],
  buttonsLocked = false,
  lockTitle = "",
  lockPop = "",
}) {
  const { t } = usePrefs();
  if (widget.kind === "lamp") {
    const on = Boolean(running) && lampIsOn(widget, ioStatus, windows, programs, amrs, conWindowRows);
    const positionBound = isPositionBind(widget);
    const windowBound = isWindowBind(widget);
    const bound = positionBound
      ? `pos ${widget.positionName || "?"} · AMR ${widget.amrId || "1"}`
      : windowBound
        ? `AMR ${widget.amrId || "?"}`
        : [widget.ip, widget.ioCode || widget.ioName].filter(Boolean).join(" · ");
    const liveLabel = windowBound ? (on ? t("mon.lampOn") : t("mon.lampOff")) : on ? "1" : "0";
    const fill = widget.fillColor || defaultFillColor(widget.kind);
    const border = widget.borderColor || defaultBorderColor(widget.kind);
    const title = running
      ? bound
        ? `${bound} · ${liveLabel}`
        : liveLabel
      : bound
        ? t("mon.waitBound", { bound })
        : t("mon.waitRun");
    return (
      <span
        className={"mon-lamp" + (on ? " is-on" : "")}
        title={title}
        style={{
          ...(isTransparentColor(fill) ? {} : { "--mon-lamp-on": fill }),
          ...(isTransparentColor(border) ? {} : { "--mon-lamp-on-border": border }),
        }}
      />
    );
  }
  if (widget.kind === "wordlamp") {
    const live = Boolean(running);
    const pic = wordLampImage(widget);
    return (
      <span className={"mon-wordlamp" + (live ? " is-live" : "")} title={`status ${pic.code}`}>
        {pic.imageSrc ? (
          <img className="mon-wordlamp-img" src={pic.imageSrc} alt="" draggable={false} />
        ) : (
          <span className="mon-wordlamp-code">{pic.code}</span>
        )}
      </span>
    );
  }
  if (widget.kind === "amrmonitor") {
    const live = Boolean(running);
    const data = widget.live || pickAmr(amrs, widget.amrId) || null;
    const fields = Array.isArray(widget.monitorFields) ? widget.monitorFields : [];
    const rows = fields.map((key) => {
      const meta = AMR_MONITOR_FIELD_OPTIONS.find((item) => item.key === key);
      let value = data ? data[key] : null;
      if (key === "amrId" && data) value = data.amrId || data.id;
      if (key === "amrName" && data) value = data.amrName || data.name;
      if (key === "status") value = normalizeAmrStatus(value);
      if (key === "loadStatus") value = normalizeLoadStatus(value);
      if (key === "batteryPercentile" && value != null && value !== "") {
        value = `${Number(value).toFixed(1)}%`;
      }
      return { key, label: meta?.label || key, value: live && value != null && value !== "" ? String(value) : "—" };
    });
    const windowRows = Array.isArray(widget.windowRows) ? widget.windowRows : [];
    return (
      <div className={"mon-amr-monitor" + (live ? " is-live" : "")}>
        <div className="mon-amr-monitor-head">
          <span className="mon-amr-monitor-kicker">AMR monitor</span>
          <div className="mon-amr-monitor-title">{widget.name || `AMR ${widget.amrId || "1"}`}</div>
        </div>
        {rows.length ? (
          <div className="mon-amr-monitor-grid">
            {rows.map((row) => (
              <div key={row.key} className={"mon-amr-monitor-row is-" + row.key}>
                <span>{row.label}</span>
                <strong className={amrMonitorValueClass(row.key, row.value)}>{row.value}</strong>
              </div>
            ))}
          </div>
        ) : null}
        {widget.showWindowStatus ? (
          <div className="mon-amr-monitor-windows">
            <div className="mon-amr-monitor-subtitle">Window status</div>
            {live && windowRows.length ? (
              windowRows.map((row) => (
                <div key={row.windowKey || row.windowName} className="mon-amr-monitor-row">
                  <span>{row.windowName || row.windowKey}</span>
                  <strong className={String(row.status) === "3" ? "is-run" : String(row.status) === "1" ? "is-ok" : ""}>
                    {windowStatusLabel(row.status)}
                  </strong>
                </div>
              ))
            ) : (
              <div className="mon-amr-monitor-empty">{live ? t("mon.noWindowAmr") : t("mon.waitRun")}</div>
            )}
          </div>
        ) : null}
      </div>
    );
  }
  if (widget.kind === "text") {
    return <span className="mon-text">{widget.text || "Text"}</span>;
  }
  if (widget.kind === "numeric") {
    const on = Boolean(running) && lampIsOn(widget, ioStatus, windows, programs, amrs, conWindowRows);
    const value = Math.max(0, Math.round(Number(widget.count) || 0));
    const positionBound = isPositionBind(widget);
    const windowBound = isWindowBind(widget);
    const programBound = isProgramNumeric(widget);
    const bound = programBound
      ? widget.programName || "program"
      : positionBound
        ? `pos ${widget.positionName || "?"} · AMR ${widget.amrId || "1"}`
        : windowBound
          ? widget.windowName || "window"
          : [widget.ip, widget.ioCode || widget.ioName].filter(Boolean).join(" · ");
    const liveLabel = windowBound ? (on ? t("mon.lampOn") : t("mon.lampOff")) : on ? "1" : "0";
    const title = running
      ? bound
        ? `${bound} · ${liveLabel}`
        : liveLabel
      : bound
        ? t("mon.waitBound", { bound })
        : t("mon.waitRun");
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
      return <span className="mon-image-empty">{t("mon.imageEmpty")}</span>;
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
  if (isStartStopKind(widget.kind)) {
    const live = Boolean(running);
    const busy = commandBusy === widget.id;
    const on = live && autoRunOn(windows);
    const label = live ? (on ? "Stop" : "Start") : widget.text || "Start / Stop";
    const iconSrc = String(widget.imageSrc || "").trim();
    return (
      <button
        className={"mon-button" + (on ? " is-stop" : "") + (busy ? " is-busy" : "") + (iconSrc ? " has-icon" : "") + (buttonsLocked ? " is-lock-pop" : "")}
        type="button"
        disabled={!live || busy || buttonsLocked}
        title={
          buttonsLocked
            ? lockTitle || t("mon.lockedTemp")
            : live
              ? on
                ? "status 3"
                : "status 1"
              : t("mon.waitRun")
        }
        onPointerDown={(event) => {
          if (!live || busy || buttonsLocked) return;
          event.stopPropagation();
          onCommand?.(widget);
        }}
      >
        {iconSrc ? <img className="mon-button-icon" src={iconSrc} alt="" draggable={false} /> : label}
        <ButtonLockPop show={buttonsLocked} label={lockPop} />
      </button>
    );
  }
  if (isCommandKind(widget.kind)) {
    const live = Boolean(running);
    const busy = commandBusy === widget.id;
    const iconSrc = String(widget.imageSrc || "").trim();
    return (
      <button
        className={"mon-button" + (busy ? " is-on" : "") + (iconSrc ? " has-icon" : "") + (buttonsLocked ? " is-lock-pop" : "")}
        type="button"
        disabled={!live || busy || buttonsLocked}
        title={
          buttonsLocked
            ? lockTitle || t("mon.lockedTemp")
            : live
              ? `AMR ${widget.amrId || "1"}`
              : t("mon.waitRun")
        }
        onPointerDown={(event) => {
          if (!live || busy || buttonsLocked) return;
          event.stopPropagation();
          onCommand?.(widget);
        }}
      >
        {iconSrc ? <img className="mon-button-icon" src={iconSrc} alt="" draggable={false} /> : commandLabel(widget, t)}
        <ButtonLockPop show={buttonsLocked} label={lockPop} />
      </button>
    );
  }
  if (widget.kind === "button") {
    const live = Boolean(running);
    const hiddenMode = widget.mode === "hidden";
    const delayMode = widget.mode !== "latch" && !hiddenMode;
    const delaySec = Math.max(1, Math.round(Number(widget.delaySec) || 1));
    const iconSrc = String(widget.imageSrc || "").trim();
    return (
      <button
        className={
          "mon-button" +
          (live && widget.on ? " is-on" : "") +
          (iconSrc ? " has-icon" : "") +
          (hiddenMode ? " is-hidden-mode" : "") +
          (buttonsLocked ? " is-lock-pop" : "")
        }
        type="button"
        disabled={!live || buttonsLocked}
        title={
          buttonsLocked
            ? lockTitle || t("mon.lockedTemp")
            : hiddenMode
            ? t("mon.hiddenTitle", {
                name: widget.name || "Hidden",
                n: Array.isArray(widget.hideIds) ? widget.hideIds.length : 0,
              })
            : widget.mode === "set"
              ? `${widget.name || "Set"} · ${widget.setValue || "0"}`
              : delayMode
              ? t("mon.buttonDelay", { name: widget.name || "Button", sec: delaySec })
              : widget.name || "Button"
        }
        onPointerDown={(event) => {
          if (!live || buttonsLocked) return;
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          onSetOn?.(delayMode ? true : !widget.on);
        }}
        onPointerUp={(event) => {
          if (!live) return;
          event.stopPropagation();
        }}
      >
        {iconSrc ? (
          <img className="mon-button-icon" src={iconSrc} alt="" draggable={false} />
        ) : (
          widget.text || widget.name || (hiddenMode ? "Hidden" : "Button")
        )}
        <ButtonLockPop show={buttonsLocked} label={lockPop} />
      </button>
    );
  }
  if (widget.kind === "datetime") {
    const format = dateFormatOf(widget.dateFormat);
    const lines = formatDatePattern(now, format.pattern).split("\n");
    const single = lines.length === 1 ? lines[0] : "";
    const sizeClass = !single ? "" : single.length > 12 ? " is-long" : single.length > 8 ? " is-mid" : "";
    return (
      <span className={"mon-datetime" + (lines.length === 1 ? " is-single" : "")}>
        <span className={"mon-datetime-time" + sizeClass}>{lines[0]}</span>
        {lines[1] ? <span className="mon-datetime-date">{lines[1]}</span> : null}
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
        : t("mon.waitAmr", { id: widget.amrId || "1" })
      : t("mon.waitRun");
    return (
      <span className={"mon-battery" + (live ? level.tone : "")} title={title}>
        <span className="mon-battery-track" aria-hidden="true">
          <span className="mon-battery-fill" style={{ width: live ? `${level.pct}%` : "0%" }} />
        </span>
        <span className="mon-battery-label">{label}</span>
      </span>
    );
  }
  if (widget.kind === "pen") {
    const d = drawPathD(widget.points);
    return (
      <svg className="mon-draw-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
        {d ? (
          <path
            d={d}
            fill="none"
            stroke="currentColor"
            strokeWidth={Math.max(1, Number(widget.strokeWidth) || 3)}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
    );
  }
  if (widget.kind === "arrow") {
    const pts = Array.isArray(widget.points) && widget.points.length >= 2 ? widget.points : [{ x: 0.05, y: 0.5 }, { x: 0.95, y: 0.5 }];
    const a = pts[0];
    const b = pts[pts.length - 1];
    return (
      <svg className="mon-draw-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs>
          <marker id={`mon-arrow-${widget.id}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0L10 5 0 10z" fill="currentColor" />
          </marker>
        </defs>
        <line
          x1={a.x * 100}
          y1={a.y * 100}
          x2={b.x * 100}
          y2={b.y * 100}
          stroke="currentColor"
          strokeWidth={Math.max(1, Number(widget.strokeWidth) || 3)}
          strokeLinecap="round"
          markerEnd={`url(#mon-arrow-${widget.id})`}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }
  if (widget.kind === "note") {
    return <span className="mon-note">{widget.text || "Note"}</span>;
  }
  if (widget.kind === "rect" || widget.kind === "ellipse") {
    return <span className="mon-shape" />;
  }
  return <span className="mon-line" />;
}

export function MonitorWorkspace({
  widgets,
  board = DEFAULT_BOARD,
  onChange,
  onBoardChange,
  onStatus,
  onCount,
  onCommand,
  onError,
  running,
  locked = false,
  fullscreen = false,
  screenLocked = false,
}) {
  const { t, theme } = usePrefs();
  const { mapId } = useSite();
  const canEdit = !locked && !running;
  const [parks, setParks] = useState([]);
  const [mapPoints, setMapPoints] = useState([]);
  const [amrs, setAmrs] = useState([]);
  const [amrCatalog, setAmrCatalog] = useState([]);
  const [mapError, setMapError] = useState("");
  const [amrError, setAmrError] = useState("");
  const [commandBusyId, setCommandBusyId] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [settingsId, setSettingsId] = useState("");
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [settingsTab, setSettingsTab] = useState("tool");
  const [savedIcons, setSavedIcons] = useState([]);
  const [iconLibraryOpen, setIconLibraryOpen] = useState(false);
  const [wordlampLibraryIndex, setWordlampLibraryIndex] = useState(-1);
  const [contextMenu, setContextMenu] = useState(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageBusyLabel, setImageBusyLabel] = useState("");
  const [imageError, setImageError] = useState("");
  const [pendingLibraryDelete, setPendingLibraryDelete] = useState(null);
  const [ioStatus, setIoStatus] = useState([]);
  const [windows, setWindows] = useState([]);
  const [conWindowRows, setConWindowRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [now, setNow] = useState(() => new Date());
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [panning, setPanning] = useState(false);
  const [drawTool, setDrawTool] = useState("");
  const [drawPreview, setDrawPreview] = useState(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [drawingOpen, setDrawingOpen] = useState(false);
  const viewportRef = useRef(null);
  const drawRef = useRef(null);
  const panRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const dragRef = useRef(null);
  const resizeRef = useRef(null);
  const boardResizeRef = useRef(null);
  const rotateRef = useRef(null);
  const lastClickRef = useRef({ id: "", at: 0, moved: false });
  const clipboardRef = useRef([]);
  const delayTimersRef = useRef(new Map());
  const [revealUntil, setRevealUntil] = useState(() => new Map());
  const prevHiddenRef = useRef(new Set());
  const onStatusRef = useRef(onStatus);
  const onCountRef = useRef(onCount);
  const numericPrevRef = useRef(new Map());
  const viewRef = useRef({ zoom: 1, pan: { x: 24, y: 24 } });
  const widgetsRef = useRef(widgets);
  const selectedIdsRef = useRef(selectedIds);
  viewRef.current = { zoom, pan };
  widgetsRef.current = widgets;
  selectedIdsRef.current = selectedIds;
  onStatusRef.current = onStatus;
  onCountRef.current = onCount;
  useEffect(() => {
    setSettingsTab("tool");
    setIconLibraryOpen(false);
    setWordlampLibraryIndex(-1);
  }, [settingsId]);

  useEffect(() => {
    const widget = widgetsRef.current.find((item) => item.id === settingsId);
    if (!settingsId || !usesIconLibrary(widget?.kind)) {
      setSavedIcons([]);
      return undefined;
    }
    let alive = true;
    listMonitorImages()
      .then((data) => {
        if (alive) setSavedIcons(Array.isArray(data?.images) ? data.images : []);
      })
      .catch(() => {
        if (alive) setSavedIcons([]);
      });
    return () => {
      alive = false;
    };
  }, [settingsId]);

  const selectedId = selectedIds[0] || "";
  const showPointLabels = board.showPointLabels !== false;
  const hiddenIds = hiddenByButtons(widgets, running);
  const hiddenKey = [...hiddenIds].sort().join("\0");

  useLayoutEffect(() => {
    const hidden = hiddenByButtons(widgets, running);
    if (!running) {
      prevHiddenRef.current = new Set();
      setRevealUntil((map) => (map.size ? new Map() : map));
      return;
    }
    const prev = prevHiddenRef.current;
    const appeared = [];
    for (const id of prev) {
      if (!hidden.has(id)) appeared.push(id);
    }
    prevHiddenRef.current = hidden;
    if (!appeared.length) return;
    setRevealUntil((map) => {
      const next = new Map(map);
      for (const id of hidden) next.delete(id);
      const until = Date.now() + HIDDEN_REVEAL_MS;
      let changed = next.size !== map.size;
      for (const id of appeared) {
        if (next.has(id)) continue;
        next.set(id, until);
        changed = true;
      }
      return changed ? next : map;
    });
  }, [hiddenKey, running, widgets]);

  useEffect(() => {
    if (!revealUntil.size) return undefined;
    const now = Date.now();
    let soonest = Infinity;
    for (const until of revealUntil.values()) {
      if (until > now) soonest = Math.min(soonest, until);
    }
    if (!Number.isFinite(soonest)) {
      setRevealUntil(new Map());
      return undefined;
    }
    const timer = setTimeout(() => {
      setRevealUntil((map) => {
        const t = Date.now();
        const next = new Map();
        for (const [id, until] of map) {
          if (until > t) next.set(id, until);
        }
        return next.size === map.size ? map : next;
      });
    }, Math.max(16, soonest - now));
    return () => clearTimeout(timer);
  }, [revealUntil]);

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
    (widgets.some((item) => isStartStopKind(item.kind)) ||
      widgets.some(
        (item) =>
          item.kind === "numeric" &&
          item.mode === "window" &&
          String(item.windowName || "").trim()
      ));
  const liveConWindowLamps =
    (running && widgets.some((item) => item.kind === "lamp" && item.mode === "window")) ||
    (canEdit && widgets.some((item) => item.id === settingsId && item.kind === "lamp" && item.mode === "window"));
  const livePrograms =
    running && widgets.some((item) => isProgramNumeric(item) && String(item.programName || "").trim());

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
      if (widget?.kind === "lamp") {
        listMonitorConWindowStatus()
          .then((data) => {
            if (!alive) return;
            setConWindowRows(Array.isArray(data?.rows) ? data.rows : []);
          })
          .catch(() => {
            if (alive) setConWindowRows([]);
          });
      }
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
    if (!liveConWindowLamps) return undefined;
    let alive = true;
    const stop = startPoll(async () => {
      try {
        const data = await listMonitorConWindowStatus();
        if (!alive) return;
        setConWindowRows(Array.isArray(data?.rows) ? data.rows : []);
      } catch {
        if (alive) setConWindowRows([]);
      }
    }, 2000);
    return () => {
      alive = false;
      stop();
    };
  }, [liveConWindowLamps]);

  useEffect(() => {
    if (!canEdit || !settingsId) return;
    const widget = widgets.find((item) => item.id === settingsId);
    if (widget?.kind !== "lamp" || widget.mode !== "window") return;
    if (String(widget.amrId || "").trim()) return;
    const ids = amrIdsFromRows(conWindowRows);
    if (ids.length !== 1) return;
    onChange(widgets.map((item) => (item.id === widget.id ? { ...item, amrId: ids[0] } : item)));
  }, [canEdit, settingsId, conWindowRows, widgets, onChange]);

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
      const boundIo =
        widget.mode !== "window" &&
        widget.mode !== "program" &&
        widget.mode !== "position" &&
        !widget.asProgram &&
        String(widget.ip || "").trim();
      const boundWindow = widget.mode === "window" && String(widget.windowName || "").trim();
      const boundPosition = widget.mode === "position" && String(widget.positionName || "").trim();
      const boundProgram = isProgramNumeric(widget);
      if (boundIo && !ioStatus.length) continue;
      if (boundWindow && !windows.length) continue;
      if (boundPosition && !amrs.length) continue;
      if (boundProgram && !programs.length) continue;
      const on = lampIsOn(widget, ioStatus, windows, programs, amrs, conWindowRows);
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
  }, [running, widgets, ioStatus, windows, programs, amrs, conWindowRows]);

  useEffect(() => {
    if (!canEdit) {
      setSelectedIds([]);
      setSettingsId("");
      setContextMenu(null);
      setDrawTool("");
      setDrawPreview(null);
      drawRef.current = null;
    }
  }, [canEdit]);

  useEffect(() => {
    if (!contextMenu) return undefined;
    function close() {
      setContextMenu(null);
    }
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [contextMenu]);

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

  function copySelected() {
    const ids = selectedIdsRef.current;
    const items = widgetsRef.current
      .filter((item) => ids.includes(item.id))
      .map((item) => ({ ...item }));
    if (!items.length) return false;
    clipboardRef.current = items;
    return true;
  }

  function cutSelected() {
    if (!copySelected()) return false;
    const ids = new Set(selectedIdsRef.current);
    onChange(widgetsRef.current.filter((item) => !ids.has(item.id)));
    setSelectedIds([]);
    setSettingsId("");
    setContextMenu(null);
    return true;
  }

  function pasteClipboard() {
    const clip = clipboardRef.current;
    if (!clip.length) return false;
    const growing = [...widgetsRef.current];
    const pasted = clip.map((item) => {
      const copy = {
        ...item,
        id: newId(),
        x: Math.round(Number(item.x) || 0) + PASTE_OFFSET,
        y: Math.round(Number(item.y) || 0) + PASTE_OFFSET,
        on: false,
      };
      if (item.kind === "button") {
        copy.name = nextButtonName(growing);
      }
      if (item.kind === "numeric" && isProgramNumeric(item)) {
        copy.programName = nextProgramName(growing, copy.id);
        copy.name = copy.programName;
      }
      growing.push(copy);
      return copy;
    });
    clipboardRef.current = pasted.map((item) => ({ ...item }));
    onChange(growing);
    setSelectedIds(pasted.map((item) => item.id));
    setContextMenu(null);
    return true;
  }

  useEffect(() => {
    if (!canEdit) return undefined;
    function onKey(event) {
      if (event.key === "Escape") {
        setSettingsId("");
        setSelectedIds([]);
        setContextMenu(null);
        setDrawTool("");
        setDrawPreview(null);
        drawRef.current = null;
        return;
      }
      if (isTypingField(event)) return;
      const mod = event.ctrlKey || event.metaKey;
      const ids = selectedIdsRef.current;
      const list = widgetsRef.current;

      if (isModLetter(event, "a")) {
        event.preventDefault();
        setSelectedIds(list.map((item) => item.id));
        return;
      }
      if (mod && event.shiftKey && event.key === "ArrowUp") {
        if (!ids.length) return;
        event.preventDefault();
        onChange(bringWidgetsToFront(list, ids));
        return;
      }
      if (mod && event.shiftKey && event.key === "ArrowDown") {
        if (!ids.length) return;
        event.preventDefault();
        onChange(sendWidgetsToBack(list, ids));
        return;
      }
      if (isModLetter(event, "c")) {
        if (!ids.length) return;
        event.preventDefault();
        copySelected();
        return;
      }
      if (isModLetter(event, "x")) {
        if (!ids.length) return;
        event.preventDefault();
        cutSelected();
        return;
      }
      if (isModLetter(event, "v")) {
        if (!clipboardRef.current.length) return;
        event.preventDefault();
        pasteClipboard();
        return;
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        if (!ids.length) return;
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
        onChange(
          list.map((item) =>
            ids.includes(item.id)
              ? { ...item, x: Math.round(item.x + dx), y: Math.round(item.y + dy) }
              : item
          )
        );
        return;
      }
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      const idList = settingsId ? [settingsId] : ids;
      if (!idList.length) return;
      event.preventDefault();
      onChange(list.filter((item) => !idList.includes(item.id)));
      setSelectedIds([]);
      setSettingsId("");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit, settingsId, onChange]);

  useEffect(() => {
    let alive = true;
    Promise.all([getMapPoints(mapId), getMapParks(mapId)])
      .then(([points, parkRows]) => {
        if (!alive) return;
        const parkCodes = new Set(
          (Array.isArray(parkRows) ? parkRows : [])
            .map((item) => String(item?.code || "").trim())
            .filter(Boolean)
        );
        const list = (Array.isArray(points) ? points : []).map((point) => ({
          ...point,
          isPark: parkCodes.has(String(point?.code || "").trim()) || isParkPoint(point),
        }));
        setMapPoints(list);
        setParks(list.filter((item) => item.isPark));
        setMapError("");
      })
      .catch((err) => {
        if (!alive) return;
        setMapPoints([]);
        setParks([]);
        setMapError(err.message);
      });
    return () => {
      alive = false;
    };
  }, [mapId]);

  useEffect(() => {
    if (!running) {
      setAmrs([]);
      setAmrError("");
    }
    let alive = true;
    const stop = startPoll(async () => {
      try {
        const rows = await getOnlineAmr();
        if (!alive) return;
        const list = Array.isArray(rows) ? rows : [];
        setAmrCatalog(list);
        if (running) {
          setAmrs(list);
          setAmrError("");
        }
      } catch (err) {
        if (!alive) return;
        if (running) setAmrError(err.message);
      }
    }, running ? 1000 : 2000);
    return () => {
      alive = false;
      stop();
    };
  }, [running]);

  const clockLive = running || widgets.some((item) => item.kind === "datetime") || settingsDraft?.kind === "datetime";
  useEffect(() => {
    if (!clockLive) return undefined;
    setNow(new Date());
    const clockTimer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(clockTimer);
  }, [clockLive]);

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
      if (screenLocked) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      const { zoom: currentZoom } = viewRef.current;
      const next = clampZoom(currentZoom + (event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP));
      if (next === currentZoom) return;
      zoomAtPoint(next, event.clientX, event.clientY);
    }
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [zoomAtPoint, screenLocked]);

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
    if (!findMonitorTool(kind)) return;
    setDrawTool("");
    const point = clientToWorld(event.clientX, event.clientY);
    onChange([...widgets, createWidget(kind, point.x, point.y, widgets)]);
  }

  function finishDrawing(endPoint) {
    const draft = drawRef.current;
    drawRef.current = null;
    setDrawPreview(null);
    if (!draft || !canEdit) return;
    const last = endPoint || draft.points[draft.points.length - 1] || { x: draft.x0, y: draft.y0 };
    if (draft.kind === "pen") {
      const box = pointsToBox(draft.points, 10);
      if (!box || draft.points.length < 2) return;
      onChange([
        ...widgetsRef.current,
        {
          ...createWidget("pen", box.x + box.w / 2, box.y + box.h / 2, widgetsRef.current),
          x: box.x,
          y: box.y,
          w: box.w,
          h: box.h,
          points: box.points,
          strokeWidth: 3,
        },
      ]);
      return;
    }
    if (draft.kind === "arrow") {
      const box = pointsToBox([{ x: draft.x0, y: draft.y0 }, last], 10);
      if (!box) return;
      onChange([
        ...widgetsRef.current,
        {
          ...createWidget("arrow", box.x + box.w / 2, box.y + box.h / 2, widgetsRef.current),
          x: box.x,
          y: box.y,
          w: box.w,
          h: box.h,
          points: box.points,
          strokeWidth: 3,
        },
      ]);
      return;
    }
    const box = boxFromDrag(draft.x0, draft.y0, last.x, last.y);
    if (draft.kind === "note" && box.w < 24 && box.h < 24) {
      onChange([
        ...widgetsRef.current,
        createWidget("note", last.x, last.y, widgetsRef.current),
      ]);
      return;
    }
    if (box.w < 8 && box.h < 8) return;
    onChange([
      ...widgetsRef.current,
      {
        ...createWidget(draft.kind, box.x + box.w / 2, box.y + box.h / 2, widgetsRef.current),
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        shape: draft.kind === "ellipse" ? "ellipse" : defaultShape(draft.kind),
      },
    ]);
  }

  function onPointerDown(event) {
    if (
      event.target.closest("[data-widget-id]") ||
      event.target.closest("button, input, select") ||
      event.target.closest("[data-resize-handle], [data-rotate-handle], [data-board-resize]")
    ) {
      return;
    }
    const middle = event.button === 1;
    const left = event.button === 0;
    if (!middle && !left) return;
    event.preventDefault();
    if (screenLocked) return;
    if (canEdit && left && drawTool) {
      const point = clientToWorld(event.clientX, event.clientY);
      drawRef.current = { kind: drawTool, x0: point.x, y0: point.y, points: [point] };
      setDrawPreview({ kind: drawTool, x0: point.x, y0: point.y, x1: point.x, y1: point.y, points: [point] });
      setSelectedIds([]);
      setSettingsId("");
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    setSelectedIds([]);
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
    if (screenLocked) return;
    if (drawRef.current && canEdit) {
      const point = clientToWorld(event.clientX, event.clientY);
      const draft = drawRef.current;
      if (draft.kind === "pen") {
        const last = draft.points[draft.points.length - 1];
        if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= 1.5) {
          draft.points.push(point);
        }
      }
      setDrawPreview({
        kind: draft.kind,
        x0: draft.x0,
        y0: draft.y0,
        x1: point.x,
        y1: point.y,
        points: draft.kind === "pen" ? [...draft.points] : [{ x: draft.x0, y: draft.y0 }, point],
      });
      return;
    }
    if (boardResizeRef.current && canEdit) {
      const { handle, ow, oh, sx, sy } = boardResizeRef.current;
      const dx = (event.clientX - sx) / zoom;
      const dy = (event.clientY - sy) / zoom;
      let w = ow;
      let h = oh;
      if (handle.includes("e")) w = ow + dx;
      if (handle.includes("s")) h = oh + dy;
      onBoardChange?.(
        clampBoard({ w, h, custom: true, showPointLabels: board.showPointLabels !== false })
      );
      return;
    }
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
      const { ids, origins, sx, sy } = dragRef.current;
      const dist = Math.hypot(event.clientX - sx, event.clientY - sy);
      if (!dragRef.current.moved) {
        if (dist < 6) return;
        dragRef.current.moved = true;
        lastClickRef.current.moved = true;
      }
      const dx = (event.clientX - sx) / zoom;
      const dy = (event.clientY - sy) / zoom;
      const idSet = new Set(ids);
      onChange(
        widgets.map((item) => {
          if (!idSet.has(item.id)) return item;
          const origin = origins[item.id] || { x: item.x, y: item.y };
          return { ...item, x: Math.round(origin.x + dx), y: Math.round(origin.y + dy) };
        })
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
    if (drawRef.current) {
      finishDrawing(clientToWorld(event.clientX, event.clientY));
    }
    resizeRef.current = null;
    boardResizeRef.current = null;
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
    if (event.button !== 0) return;
    if (event.target.closest("[data-resize-handle], [data-rotate-handle]")) return;
    event.stopPropagation();
    const now = Date.now();
    const prev = lastClickRef.current;
    const multi = event.shiftKey || event.ctrlKey || event.metaKey;
    if (!multi && prev.id === widget.id && now - prev.at < 450 && !prev.moved) {
      lastClickRef.current = { id: "", at: 0, moved: false };
      dragRef.current = null;
      setSelectedIds([widget.id]);
      openSettings(widget.id);
      return;
    }
    let nextIds;
    if (multi) {
      nextIds = selectedIds.includes(widget.id)
        ? selectedIds.filter((id) => id !== widget.id)
        : [...selectedIds, widget.id];
      if (!nextIds.length) nextIds = [widget.id];
    } else if (selectedIds.includes(widget.id) && selectedIds.length > 1) {
      nextIds = selectedIds;
    } else {
      nextIds = [widget.id];
    }
    setSelectedIds(nextIds);
    lastClickRef.current = { id: widget.id, at: now, moved: false };
    const origins = {};
    for (const item of widgets) {
      if (nextIds.includes(item.id)) origins[item.id] = { x: item.x, y: item.y };
    }
    dragRef.current = {
      ids: nextIds,
      origins,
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
    setSelectedIds([widget.id]);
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

  function startBoardResize(event, handle) {
    if (!canEdit) return;
    event.stopPropagation();
    event.preventDefault();
    boardResizeRef.current = {
      handle,
      ow: mapW,
      oh: mapH,
      sx: event.clientX,
      sy: event.clientY,
    };
    viewportRef.current?.setPointerCapture?.(event.pointerId);
  }

  function setBoardSize(next) {
    if (!canEdit) return;
    onBoardChange?.(
      clampBoard({
        ...next,
        custom: true,
        showPointLabels: board.showPointLabels !== false,
      })
    );
  }

  function fitBoardToMap() {
    if (!canEdit) return;
    onBoardChange?.(boardSizeForBounds(liveBounds, board));
  }

  function selectedList() {
    return selectedIds.length ? selectedIds : settingsId ? [settingsId] : [];
  }

  function arrange(next) {
    if (!canEdit) return;
    onChange(next);
    setContextMenu(null);
  }

  function bringSelectedFront() {
    const ids = selectedList();
    if (!ids.length) return;
    arrange(bringWidgetsToFront(widgets, ids));
  }

  function sendSelectedBack() {
    const ids = selectedList();
    if (!ids.length) return;
    arrange(sendWidgetsToBack(widgets, ids));
  }

  function alignSelected(mode) {
    const ids = selectedList();
    if (ids.length < 2) return;
    arrange(alignWidgets(widgets, ids, mode));
  }

  function distributeSelected(axis) {
    const ids = selectedList();
    if (ids.length < 3) return;
    arrange(distributeWidgets(widgets, ids, axis));
  }

  function openWidgetMenu(event, widget) {
    if (!canEdit) return;
    event.preventDefault();
    event.stopPropagation();
    const ids = selectedIds.includes(widget.id) && selectedIds.length > 1 ? selectedIds : [widget.id];
    setSelectedIds(ids);
    setContextMenu({ x: event.clientX, y: event.clientY });
  }

  function startRotate(event, widget) {
    if (!canEdit) return;
    event.stopPropagation();
    event.preventDefault();
    setSelectedIds([widget.id]);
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
    if (screenLocked) return;
    const viewport = viewportRef.current;
    if (!viewport) {
      setZoom((z) => clampZoom(z + step));
      return;
    }
    const rect = viewport.getBoundingClientRect();
    zoomAtPoint(clampZoom(zoom + step), rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  const alignedAmrs = amrs.map((amr) => alignToBoard(amr, mapPoints)).filter(Boolean);
  const routeWorld = running
    ? alignedAmrs.flatMap((amr) =>
        collectRoutePoints(amr.unFinishRoute)
          .map((point) => alignToBoard(point, mapPoints))
          .filter(Boolean)
      )
    : [];
  const liveBounds = expandBounds(null, [...mapPoints, ...(running ? alignedAmrs : []), ...routeWorld]);
  const autoBoard = boardSizeForBounds(liveBounds, board);
  const mapW = board.custom ? board.w : autoBoard.w;
  const mapH = board.custom ? board.h : autoBoard.h;

  const boardPoints = mapPoints.map((point, index) => {
    const screen = toScreenFromBounds(liveBounds, point.x, point.y, mapW, mapH);
    return { ...point, sx: screen.x, sy: screen.y, key: point.code || `${point.x},${point.y},${index}` };
  });
  const boardAmrs = alignedAmrs.map((amr) => {
    const screen = toScreenFromBounds(liveBounds, amr.x, amr.y, mapW, mapH);
    return { ...amr, sx: screen.x, sy: screen.y };
  });
  const boardRoutes = running
    ? boardAmrs
        .map((amr) => {
          const points = collectRoutePoints(amr.unFinishRoute)
            .map((point) => alignToBoard(point, mapPoints))
            .filter(Boolean);
          if (Number.isFinite(amr.x) && Number.isFinite(amr.y)) {
            const first = points[0];
            if (!first || Math.abs(first.x - amr.x) > 0.05 || Math.abs(first.y - amr.y) > 0.05) {
              points.unshift({ x: amr.x, y: amr.y });
            }
          }
          if (points.length < 2) return null;
          const d = points
            .map((point) => toScreenFromBounds(liveBounds, point.x, point.y, mapW, mapH))
            .map((point, index) => `${index ? "L" : "M"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
            .join(" ");
          return d ? { id: amr.id, d } : null;
        })
        .filter(Boolean)
    : [];

  const settings = settingsDraft && settingsDraft.id === settingsId ? settingsDraft : null;
  const settingsTool = findMonitorTool(settings?.kind);
  const settingsLabel = settingsTool?.labelKey ? t(settingsTool.labelKey) : settingsTool?.label || "Setting";
  const hiddenButtons = (widgets || []).filter((item) => item.kind === "button" && item.mode === "hidden");
  const lampLockedIds = idsLockedByWindowLamps(
    widgets,
    running,
    ioStatus,
    windows,
    programs,
    amrs,
    conWindowRows
  );

  function openSettings(id) {
    const widget = widgetsRef.current.find((item) => item.id === id);
    if (!widget) return;
    setSettingsDraft(structuredClone(widget));
    setSettingsId(id);
  }

  function patchSettings(patch) {
    setSettingsDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  function patchPictureRow(index, nextRow) {
    setSettingsDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        pictureMap: (prev.pictureMap || []).map((row, i) => (i === index ? { ...row, ...nextRow } : row)),
      };
    });
  }

  function saveSettings() {
    if (settingsDraft) {
      onChange(widgets.map((item) => (item.id === settingsDraft.id ? settingsDraft : item)));
    }
    closeSettings();
  }

  function closeSettings() {
    setSettingsId("");
    setSettingsDraft(null);
    setIconLibraryOpen(false);
    setWordlampLibraryIndex(-1);
    setImageBusy(false);
    setImageBusyLabel("");
    setImageError("");
    setPendingLibraryDelete(null);
  }

  async function onPickMonitorImage(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !settings) return;
    setImageBusy(true);
    setImageBusyLabel(t("tool.imageUploading"));
    setImageError("");
    try {
      const data = await uploadMonitorImage(file);
      patchSettings({ imageSrc: data.url || "" });
      if (settings.kind === "image") {
        const listed = await listMonitorImages().catch(() => null);
        if (listed) setSavedIcons(Array.isArray(listed.images) ? listed.images : []);
      }
    } catch (err) {
      setImageError(err.message || t("tool.imageFail"));
    } finally {
      setImageBusy(false);
      setImageBusyLabel("");
    }
  }

  function stripLibraryImage(widget, url) {
    if (!widget) return widget;
    let next = widget;
    if (next.imageSrc === url) next = { ...next, imageSrc: "", imageName: "" };
    if (Array.isArray(next.pictureMap) && next.pictureMap.some((row) => row?.imageSrc === url)) {
      next = {
        ...next,
        pictureMap: next.pictureMap.map((row) => (row?.imageSrc === url ? { ...row, imageSrc: "" } : row)),
      };
    }
    return next;
  }

  function askRemoveLibraryImage(item) {
    const url = String(item?.url || "");
    if (!url || imageBusy) return;
    setImageError("");
    setPendingLibraryDelete(item);
  }

  async function confirmRemoveLibraryImage() {
    const item = pendingLibraryDelete;
    const url = String(item?.url || "");
    const filename = url.split("/").filter(Boolean).pop();
    if (!filename || imageBusy) return;
    setImageBusy(true);
    setImageBusyLabel(t("mon.deletingImage"));
    setImageError("");
    try {
      await deleteMonitorImage(filename);
      setSavedIcons((prev) => prev.filter((row) => row.url !== url));
      onChange(widgetsRef.current.map((widget) => stripLibraryImage(widget, url)));
      setSettingsDraft((prev) => (prev ? stripLibraryImage(prev, url) : prev));
      setPendingLibraryDelete(null);
    } catch (err) {
      setImageError(err.message || t("mon.deleteImageFail"));
    } finally {
      setImageBusy(false);
      setImageBusyLabel("");
    }
  }

  async function setButtonOn(widget, on) {
    if (!running) return;
    if (lampLockedIds.has(widget.id)) return;
    const delayMode = widget.mode !== "latch" && widget.mode !== "hidden";
    const prev = delayTimersRef.current.get(widget.id);
    if (prev) {
      clearTimeout(prev);
      delayTimersRef.current.delete(widget.id);
    }
    try {
      await onStatus?.(widget.id, on);
    } catch {
      return;
    }
    if (!on || !delayMode) return;
    const ms = Math.max(1000, Math.round((Number(widget.delaySec) || 1) * 1000));
    const timer = setTimeout(() => {
      delayTimersRef.current.delete(widget.id);
      onStatusRef.current?.(widget.id, false);
    }, ms);
    delayTimersRef.current.set(widget.id, timer);
  }

  async function runCommand(widget) {
    if (!running || commandBusyId) return;
    if (lampLockedIds.has(widget.id)) return;
    if (isStartStopKind(widget.kind)) {
      setCommandBusyId(widget.id);
      try {
        const on = autoRunOn(windows);
        const data = await setMonitorAutoStatus({ status: on ? "0" : "1" });
        if (Array.isArray(data?.windows)) setWindows(data.windows);
      } catch {
        /* keep current windows until the next poll */
      } finally {
        setCommandBusyId("");
      }
      return;
    }
    if (!isCommandKind(widget.kind)) return;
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
          <button
            type="button"
            className={"mon-cat-toggle is-tools" + (toolsOpen ? " is-open" : "")}
            aria-expanded={toolsOpen}
            onClick={() => setToolsOpen((open) => !open)}
          >
            <span className="mon-cat-label">
              <span className="mon-cat-mark" aria-hidden="true" />
              <span className="mon-cat-name">{t("mon.tools")}</span>
              <span className="mon-cat-count">{MONITOR_TOOLS.length}</span>
            </span>
            <span className="mon-cat-chevron" aria-hidden="true">▾</span>
          </button>
          {toolsOpen ? (
            <div className="mon-cat-body is-tools">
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
            </div>
          ) : null}
          <button
            type="button"
            className={"mon-cat-toggle is-drawing" + (drawingOpen ? " is-open" : "")}
            aria-expanded={drawingOpen}
            onClick={() => {
              setDrawingOpen((open) => {
                const next = !open;
                if (!next) setDrawTool("");
                return next;
              });
            }}
          >
            <span className="mon-cat-label">
              <span className="mon-cat-mark" aria-hidden="true" />
              <span className="mon-cat-name">{t("mon.drawing")}</span>
              <span className="mon-cat-count">{DRAW_TOOLS.length}</span>
            </span>
            <span className="mon-cat-chevron" aria-hidden="true">▾</span>
          </button>
          {drawingOpen ? (
            <div className="mon-cat-body is-drawing">
              <div className="toolbox-order">{t("mon.drawingHint")}</div>
              {DRAW_TOOLS.map((item) => (
                <div
                  key={item.kind}
                  className={"toolbox-item kind-io mon-tool" + (drawTool === item.kind ? " is-active" : "")}
                  draggable={canEdit}
                  onClick={() => setDrawTool((prev) => (prev === item.kind ? "" : item.kind))}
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
                    <strong>{t(item.labelKey)}</strong>
                  </div>
                  <span>{t(item.hintKey)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </aside>
      ) : null}

      <section
        className={
          "workspace canvas-viewport" +
          (panning ? " is-panning" : "") +
          (screenLocked ? " is-screen-locked" : "") +
          (canEdit && drawTool ? " is-drawing" : "")
        }
        ref={viewportRef}
        onDragOver={(event) => event.preventDefault()}
        onDrop={applyDrop}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onAuxClick={(event) => event.preventDefault()}
      >
        <CanvasControls>
          <div className="canvas-zoom">
            <button
              className="btn btn-ghost canvas-btn"
              type="button"
              disabled={screenLocked}
              title={t("block.zoomOut")}
              onClick={() => zoomBy(-ZOOM_STEP)}
            >
              −
            </button>
            <button
              className="btn btn-ghost canvas-btn zoom-label"
              type="button"
              disabled={screenLocked}
              title={t("block.zoomReset")}
              onClick={() => {
                if (screenLocked) return;
                setZoom(1);
                setPan({ x: 24, y: 24 });
              }}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              className="btn btn-ghost canvas-btn"
              type="button"
              disabled={screenLocked}
              title={t("block.zoomIn")}
              onClick={() => zoomBy(ZOOM_STEP)}
            >
              +
            </button>
          </div>
          {canEdit ? (
            <div className="mon-arrange">
              <button
                className="btn btn-ghost canvas-btn"
                type="button"
                disabled={!selectedList().length}
                title={t("mon.front")}
                onClick={bringSelectedFront}
              >
                {t("mon.frontShort")}
              </button>
              <button
                className="btn btn-ghost canvas-btn"
                type="button"
                disabled={!selectedList().length}
                title={t("mon.back")}
                onClick={sendSelectedBack}
              >
                {t("mon.backShort")}
              </button>
              <span className="mon-arrange-split" />
              {[
                ["left", "mon.alignLeft", "L"],
                ["center", "mon.alignCenter", "C"],
                ["right", "mon.alignRight", "R"],
                ["top", "mon.alignTop", "T"],
                ["middle", "mon.alignMiddle", "M"],
                ["bottom", "mon.alignBottom", "B"],
              ].map(([mode, key, label]) => (
                <button
                  key={mode}
                  className="btn btn-ghost canvas-btn"
                  type="button"
                  disabled={selectedList().length < 2}
                  title={t(key)}
                  onClick={() => alignSelected(mode)}
                >
                  {label}
                </button>
              ))}
              <button
                className="btn btn-ghost canvas-btn"
                type="button"
                disabled={selectedList().length < 3}
                title={t("mon.distributeH")}
                onClick={() => distributeSelected("h")}
              >
                ↔
              </button>
              <button
                className="btn btn-ghost canvas-btn"
                type="button"
                disabled={selectedList().length < 3}
                title={t("mon.distributeV")}
                onClick={() => distributeSelected("v")}
              >
                ↕
              </button>
            </div>
          ) : null}
          {canEdit ? (
            <div className="mon-board-size">
              <label>
                W
                <input
                  type="number"
                  min={MIN_BOARD.w}
                  max={MAX_BOARD.w}
                  value={mapW}
                  onChange={(event) => setBoardSize({ w: event.target.value, h: mapH })}
                />
              </label>
              <label>
                H
                <input
                  type="number"
                  min={MIN_BOARD.h}
                  max={MAX_BOARD.h}
                  value={mapH}
                  onChange={(event) => setBoardSize({ w: mapW, h: event.target.value })}
                />
              </label>
              <button className="btn btn-ghost canvas-btn" type="button" onClick={fitBoardToMap}>
                {t("mon.fitMap")}
              </button>
              <button
                className={"btn btn-ghost canvas-btn" + (showPointLabels ? " is-active" : "")}
                type="button"
                title={t("mon.togglePoints")}
                onClick={() =>
                  onBoardChange?.(
                    clampBoard({
                      ...board,
                      w: mapW,
                      h: mapH,
                      custom: board.custom,
                      showPointLabels: !showPointLabels,
                    })
                  )
                }
              >
                {showPointLabels ? "Hide labels" : "Show labels"}
              </button>
            </div>
          ) : null}
        </CanvasControls>
        <div className={running || amrError || mapError ? "canvas-status" : "canvas-hint"}>
          {running
            ? amrError
              ? `AMR: ${amrError}`
              : t("mon.runStats", { amrs: boardAmrs.length, points: mapPoints.length, parks: parks.length })
            : mapError
              ? t("mon.mapError", { error: mapError })
              : locked
                ? "Click Edit to arrange tools."
                : drawTool
                  ? t("mon.drawHint")
                  : "Design your monitor layout"}
        </div>
        <div
          className="canvas-surface"
          style={{
            transform: `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px) scale(${zoom})`,
            transformOrigin: "0 0",
          }}
        >
          <div className={"mon-board" + (canEdit ? " is-resizable" : "")} style={{ width: mapW, height: mapH }}>
            {boardPoints.map((point) => (
              <div
                key={point.key}
                className={"mon-park" + (point.isPark ? "" : " is-vertex")}
                style={{ left: point.sx, top: point.sy }}
                title={`${point.code || t("mon.point")} (${point.x}, ${point.y})`}
              >
                <span className="mon-park-dot" />
                {showPointLabels && point.code ? <span className="mon-park-code">{point.code}</span> : null}
              </div>
            ))}
            {running && boardRoutes.length ? (
              <svg className="mon-route-layer" width={mapW} height={mapH} aria-hidden="true">
                {boardRoutes.map((route) => (
                  <path key={route.id} className="mon-route-line" d={route.d} />
                ))}
              </svg>
            ) : null}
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
            {widgets
              .filter((widget) => widget.kind !== "map")
              .filter((widget) => !hiddenByButtons(widgets, running).has(widget.id))
              .map((widget) => {
              const isRevealing = revealingNow(revealUntil, widget.id);
              const lampLocked = lampLockedIds.has(widget.id);
              const lockThis = isRevealing || lampLocked;
              const lockTitle = isRevealing
                ? t("mon.lockWait")
                : lampLocked
                  ? t("mon.lockLamp")
                  : "";
              const lockPop = isRevealing ? t("mon.lockPopWait") : lampLocked ? t("mon.lockPop") : "";
              return (
              <div
                key={widget.id}
                data-widget-id={widget.id}
                className={
                  "mon-widget kind-" +
                  widget.kind +
                  (selectedIds.includes(widget.id) || settingsId === widget.id ? " is-selected" : "") +
                  (running ? " is-live" : "") +
                  (isRevealing ? " is-revealing" : "") +
                  (lockThis ? " is-lock-pop" : "")
                }
                style={{
                  ...widgetFrameStyle(liveStartStopFrame(widget, running, windows), theme),
                  ...(isRevealing ? { "--mon-reveal-ms": `${HIDDEN_REVEAL_MS}ms` } : {}),
                }}
                title={isRevealing ? t("mon.lockWait") : undefined}
                onPointerDown={(event) => {
                  if (isRevealing) {
                    event.preventDefault();
                    event.stopPropagation();
                    return;
                  }
                  startWidgetDrag(event, widget);
                }}
                onContextMenu={(event) => openWidgetMenu(event, widget)}
                onDoubleClick={() => {
                  if (canEdit) openSettings(widget.id);
                }}
              >
                <div className={"mon-widget-reveal" + (isRevealing ? " is-playing" : "")}>
                <WidgetBody
                  widget={widget}
                  running={running}
                  now={now}
                  ioStatus={ioStatus}
                  windows={windows}
                  programs={programs}
                  conWindowRows={conWindowRows}
                  commandBusy={commandBusyId}
                  amrs={amrs}
                  buttonsLocked={lockThis}
                  lockTitle={lockTitle}
                  lockPop={lockPop}
                  onSetOn={(on) => {
                    if (lockThis) return;
                    setButtonOn(widget, on);
                  }}
                  onCommand={(item) => {
                    if (lockThis) return;
                    runCommand(item);
                  }}
                />
                </div>
                {canEdit && selectedIds.includes(widget.id) && selectedIds.length === 1 ? (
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
              );
            })}
            {canEdit
              ? ["e", "s", "se"].map((handle) => (
                  <span
                    key={handle}
                    className={`mon-handle mon-handle-${handle} mon-board-handle`}
                    data-board-resize={handle}
                    onPointerDown={(event) => startBoardResize(event, handle)}
                  />
                ))
              : null}
            <DrawPreview preview={drawPreview} />
          </div>
        </div>
      </section>
      {settings && canEdit ? (
        <div className="confirm-overlay" onDoubleClick={closeSettings}>
          <div
            className="confirm-dialog mon-settings-dialog"
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <h3>{t("mon.settingsTitle", { label: settingsLabel })}</h3>
            <div className="mon-settings-tabs" role="tablist" aria-label={t("mon.settingsTabs")}>
              <button
                type="button"
                role="tab"
                id="mon-settings-tab-tool"
                aria-selected={settingsTab === "tool"}
                aria-controls="mon-settings-panel"
                className={"mon-settings-tab" + (settingsTab === "tool" ? " is-on" : "")}
                onClick={() => setSettingsTab("tool")}
              >
                <span className="mon-settings-tab-kicker"></span>
                {t("mon.settingsTool")}
              </button>
              <button
                type="button"
                role="tab"
                id="mon-settings-tab-shape"
                aria-selected={settingsTab === "shape"}
                aria-controls="mon-settings-panel"
                className={"mon-settings-tab" + (settingsTab === "shape" ? " is-on" : "")}
                onClick={() => setSettingsTab("shape")}
              >
                <span className="mon-settings-tab-kicker"></span>
                {t("mon.shapeEditor")}
              </button>
            </div>
            <div
              className="mon-props mon-settings-body"
              id="mon-settings-panel"
              role="tabpanel"
              aria-labelledby={settingsTab === "shape" ? "mon-settings-tab-shape" : "mon-settings-tab-tool"}
            >
              {settingsTab === "tool" ? (
              settings.kind === "lamp" || settings.kind === "numeric" ? (
                <>
                  <label className="mon-prop">
                    <span>{t("mon.dataSource")}</span>
                    <select
                      value={
                        isProgramNumeric(settings)
                          ? "program"
                          : settings.mode === "window"
                            ? "window"
                            : settings.mode === "position"
                              ? "position"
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
                            positionName: "",
                            windowName: settings.kind === "lamp" ? "" : settings.windowName || "",
                            name:
                              settings.kind === "lamp"
                                ? settings.amrId || ""
                                : settings.windowName || "",
                            amrId: settings.kind === "lamp" ? settings.amrId || "" : "",
                            hiddenButtonId: settings.kind === "lamp" ? settings.hiddenButtonId || "" : "",
                            on: false,
                          });
                          return;
                        }
                        if (source === "position") {
                          patchSettings({
                            mode: "position",
                            asProgram: false,
                            ip: "",
                            ioCode: "",
                            ioName: "",
                            windowName: "",
                            positionName: settings.positionName || "",
                            amrId: settings.amrId || "1",
                            name: settings.positionName || "",
                            hiddenButtonId: "",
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
                            positionName: "",
                            name: programName,
                            programName,
                            hiddenButtonId: "",
                            on: false,
                          });
                          return;
                        }
                        patchSettings({
                          mode: "",
                          asProgram: false,
                          windowName: "",
                          positionName: "",
                          amrId: settings.kind === "lamp" ? "" : settings.amrId,
                          name: settings.ioCode || "",
                          hiddenButtonId: "",
                          on: false,
                        });
                      }}
                    >
                      <option value="io">IO</option>
                      <option value="window">Window</option>
                      <option value="position">Position (AMR)</option>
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
                      
                    </>
                  ) : settings.mode === "window" ? (
                    <>
                      {settings.kind === "lamp" ? (
                        <label className="mon-prop">
                          <span>{t("field.amr")}</span>
                          <AmrIdSelect
                            value={settings.amrId || ""}
                            catalog={amrCatalog}
                            allowEmpty
                            pickLabel={t("mon.pickAmr")}
                            emptyLabel={t("mon.noAmr")}
                            onPick={(amrId) =>
                              patchSettings({
                                amrId,
                                name: amrId,
                                windowName: "",
                                on: lampOnFromAmrStatus({ amrId }, conWindowRows),
                              })
                            }
                          />
                        </label>
                      ) : (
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
                              {windows.length ? t("mon.pickWindow") : t("mon.noWindow")}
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
                      )}
                      
                      {settings.kind === "lamp" ? (
                        <label className="mon-prop">
                          <span>Hidden button</span>
                          <select
                            value={settings.hiddenButtonId || ""}
                            onChange={(event) => patchSettings({ hiddenButtonId: event.target.value })}
                          >
                            <option value="">
                              {hiddenButtons.length ? t("mon.noHiddenBind") : t("mon.noHiddenButton")}
                            </option>
                            {hiddenButtons.map((btn) => (
                              <option key={btn.id} value={btn.id}>
                                {btn.name || btn.text || btn.id}
                              </option>
                            ))}
                            {settings.hiddenButtonId &&
                            !hiddenButtons.some((btn) => btn.id === settings.hiddenButtonId) ? (
                              <option value={settings.hiddenButtonId}>{settings.hiddenButtonId}</option>
                            ) : null}
                          </select>
                          <p className="mon-settings-empty">
                            {t("mon.lampLockHint")}
                          </p>
                        </label>
                      ) : null}
                    </>
                  ) : settings.mode === "position" ? (
                    <>
                      <label className="mon-prop">
                        <span>{t("field.amr")}</span>
                        <AmrIdSelect
                          value={settings.amrId || "1"}
                          catalog={amrCatalog}
                          pickLabel={t("mon.pickAmr")}
                          emptyLabel={t("mon.noAmr")}
                          onPick={(amrId) => patchSettings({ amrId: amrId || "1" })}
                        />
                      </label>
                      <label className="mon-prop">
                        <span>Position</span>
                        <input
                          list={`mon-pos-${settings.id}`}
                          value={settings.positionName || ""}
                          onChange={(event) => {
                            const positionName = event.target.value;
                            patchSettings({
                              mode: "position",
                              positionName,
                              name: positionName,
                              on: false,
                            });
                          }}
                          placeholder={t("mon.pickPosition")}
                        />
                        <datalist id={`mon-pos-${settings.id}`}>
                          {[
                            ...new Set([
                              ...(Array.isArray(parks) ? parks : []).map((p) => String(p.code || "").trim()),
                              ...(Array.isArray(mapPoints) ? mapPoints : []).map((p) => String(p.code || "").trim()),
                              ...(Array.isArray(amrs) ? amrs : []).map((a) => String(a.positionName || "").trim()),
                            ].filter(Boolean)),
                          ].map((code) => (
                            <option key={code} value={code} />
                          ))}
                        </datalist>
                      </label>
                      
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
                      <option value="">{uniqueIps(ioStatus).length ? t("mon.pickIp") : t("mon.noIoData")}</option>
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
                    <span>Input/Output</span>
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
                            ? t("mon.pickIo")
                            : t("mon.ipNoIo")
                          : t("mon.pickIpFirst")}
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
                      placeholder={t("mon.buttonTextPh")}
                    />
                  </label>
                  <label className="mon-prop">
                    <span>{t("mon.buttonType")}</span>
                    <select
                      value={
                        settings.mode === "latch"
                          ? "latch"
                          : settings.mode === "hidden"
                            ? "hidden"
                            : settings.mode === "set"
                              ? "set"
                              : "momentary"
                      }
                      onChange={(event) =>
                        patchSettings({
                          mode: event.target.value,
                          on: false,
                          hideIds: event.target.value === "hidden" ? settings.hideIds || [] : [],
                          setWordId: event.target.value === "set" ? settings.setWordId || "" : "",
                          setValue: event.target.value === "set" ? settings.setValue || "" : "",
                        })
                      }
                    >
                      <option value="momentary">Delay</option>
                      <option value="latch">ON / OFF</option>
                      <option value="hidden">Hidden</option>
                      <option value="set">Set</option>
                    </select>
                  </label>
                  {settings.mode === "hidden" ? (
                    <>
                      <label className="mon-prop">
                        <span>{t("mon.pickNodes")}</span>
                        <select
                          multiple
                          size={Math.min(8, Math.max(3, widgets.length))}
                          value={settings.hideIds || []}
                          onChange={(event) => {
                            const hideIds = Array.from(event.target.selectedOptions).map((opt) => opt.value);
                            patchSettings({ hideIds });
                          }}
                        >
                          {widgets
                            .filter((item) => item.id !== settings.id)
                            .map((item) => (
                              <option key={item.id} value={item.id}>
                                {((findMonitorTool(item.kind)?.labelKey
                                  ? t(findMonitorTool(item.kind).labelKey)
                                  : findMonitorTool(item.kind)?.label) || item.kind) +
                                  " · " +
                                  (item.name || item.text || item.id.slice(0, 8))}
                              </option>
                            ))}
                        </select>
                      </label>
                      <p className="mon-settings-empty">{t("mon.hideRun")}</p>
                    </>
                  ) : settings.mode === "set" ? (
                    <>
                      <label className="mon-prop">
                        <span>Word lamp</span>
                        <select
                          value={settings.setWordId || ""}
                          onChange={(event) => patchSettings({ setWordId: event.target.value })}
                        >
                          <option value="">
                            {widgets.some((item) => item.kind === "wordlamp")
                              ? t("block.wordlampPick")
                              : t("block.wordlampEmpty")}
                          </option>
                          {widgets
                            .filter((item) => item.kind === "wordlamp")
                            .map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name || item.text || item.id.slice(0, 8)}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="mon-prop">
                        <span>{t("block.wordlampValue")}</span>
                        <input
                          value={settings.setValue || ""}
                          onChange={(event) => patchSettings({ setValue: event.target.value })}
                          placeholder={t("block.wordlampValuePh")}
                          list={settings.setWordId ? `mon-set-word-${settings.id}` : undefined}
                        />
                        {settings.setWordId ? (
                          <datalist id={`mon-set-word-${settings.id}`}>
                            {(
                              widgets.find((item) => item.id === settings.setWordId && item.kind === "wordlamp")
                                ?.pictureMap || []
                            ).map((row) => (
                              <option key={row.code} value={row.code}>
                                {row.name || row.code}
                              </option>
                            ))}
                          </datalist>
                        ) : null}
                      </label>
                      <p className="mon-settings-empty">
                        {t("mon.setWordHint")}
                      </p>
                    </>
                  ) : settings.mode !== "latch" ? (
                    <label className="mon-prop">
                      <span>{t("mon.delayTime", { sec: Math.max(1, Math.round(Number(settings.delaySec) || 1)) })}</span>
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
                  <label className="mon-prop mon-prop-check">
                    <span>{t("mon.checkLift")}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.checkLift)}
                      onChange={(event) =>
                        patchSettings({
                          checkLift: event.target.checked,
                          checkLiftStatus: event.target.checked
                            ? settings.checkLiftStatus === "FULL"
                              ? "FULL"
                              : "EMPTY"
                            : settings.checkLiftStatus || "EMPTY",
                          amrId: event.target.checked ? settings.amrId || "1" : settings.amrId || "",
                        })
                      }
                    />
                  </label>
                  {settings.checkLift ? (
                    <label className="mon-prop">
                      <span>{t("field.amr")}</span>
                      <AmrIdSelect
                        value={settings.amrId || "1"}
                        catalog={amrCatalog}
                        pickLabel={t("mon.pickAmr")}
                        emptyLabel={t("mon.noAmr")}
                        onPick={(amrId) => patchSettings({ amrId: amrId || "1" })}
                      />
                    </label>
                  ) : null}
                  {settings.checkLift ? (
                    <label className="mon-prop">
                      <span>{t("mon.checkStatus")}</span>
                      <select
                        value={settings.checkLiftStatus === "FULL" ? "FULL" : "EMPTY"}
                        onChange={(event) =>
                          patchSettings({
                            checkLiftStatus: event.target.value === "FULL" ? "FULL" : "EMPTY",
                          })
                        }
                      >
                        <option value="EMPTY">EMPTY</option>
                        <option value="FULL">FULL</option>
                      </select>
                    </label>
                  ) : null}
                  {settings.checkLift ? (
                    <p className="mon-settings-empty">
                      {t("mon.checkLiftHint", { status: settings.checkLiftStatus === "FULL" ? "FULL" : "EMPTY" })}
                    </p>
                  ) : null}
                  <p className="mon-settings-empty">{t("mon.useIcon")}</p>
                  <IconLibraryFields
                    imageSrc={settings.imageSrc}
                    onOpen={() => setIconLibraryOpen(true)}
                    onClear={() => patchSettings({ imageSrc: "", imageName: "" })}
                    t={t}
                  />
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
                  <button
                    className="btn btn-ghost mon-icon-library-open"
                    type="button"
                    onClick={() => setIconLibraryOpen(true)}
                  >
                    {t("mon.pickLibrary")}
                  </button>
                  {settings.imageSrc ? (
                    <div className="mon-image-preview">
                      <img src={settings.imageSrc} alt="" />
                      <button
                        className="btn btn-ghost"
                        type="button"
                        onClick={() => patchSettings({ imageSrc: "" })}
                      >
                        {t("common.cancel")}
                      </button>
                    </div>
                  ) : (
                    <p className="mon-settings-empty">{t("mon.noImagePick")}</p>
                  )}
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
                  {imageBusy ? (
                    <p className="mon-settings-empty">{imageBusyLabel || t("tool.imageUploading")}</p>
                  ) : null}
                  {imageError ? <p className="mon-settings-empty">{imageError}</p> : null}
                </>
              ) : settings.kind === "wordlamp" ? (
                <>
                  <label className="mon-prop">
                    <span>Name</span>
                    <input
                      value={settings.name || ""}
                      onChange={(event) => patchSettings({ name: event.target.value })}
                      placeholder="Word lamp"
                    />
                  </label>
                  
                  {(settings.pictureMap || []).map((row, index) => (
                    <div key={`${row.code}-${index}`} className="mon-picture-row">
                      <label className="mon-prop mon-picture-code">
                        <span>Code</span>
                        <div className="mon-picture-code-row">
                          <input
                            value={row.code}
                            onChange={(event) => {
                              const pictureMap = [...(settings.pictureMap || [])];
                              pictureMap[index] = { ...row, code: event.target.value };
                              patchSettings({ pictureMap });
                            }}
                          />
                          <button
                            className="btn btn-ghost mon-picture-remove"
                            type="button"
                            onClick={() =>
                              patchSettings({
                                pictureMap: (settings.pictureMap || []).filter((_, i) => i !== index),
                              })
                            }
                          >
                            {t("common.delete")}
                          </button>
                        </div>
                      </label>
                      <div className="mon-prop mon-picture-image">
                        <span>{t("mon.picture")}</span>
                        <button
                          className={"mon-picture-thumb" + (row.imageSrc ? " has-image" : "")}
                          type="button"
                          onClick={() => {
                            setWordlampLibraryIndex(index);
                            setIconLibraryOpen(true);
                          }}
                        >
                          {row.imageSrc ? (
                            <img className="mon-picture-preview" src={row.imageSrc} alt="" />
                          ) : (
                            <span className="mon-picture-add" aria-hidden="true">+</span>
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={() => {
                      const used = new Set((settings.pictureMap || []).map((row) => String(row.code)));
                      let next = 0;
                      while (used.has(String(next))) next += 1;
                      patchSettings({
                        pictureMap: [
                          ...(settings.pictureMap || []),
                          { code: String(next), imageSrc: "", name: String(next) },
                        ],
                      });
                    }}
                  >
                    {t("mon.addStatus")}
                  </button>
                  {imageBusy ? <p className="mon-settings-empty">{t("tool.imageUploading")}</p> : null}
                  {imageError ? <p className="mon-settings-empty">{imageError}</p> : null}
                </>
              ) : settings.kind === "amrmonitor" ? (
                <>
                  <label className="mon-prop">
                    <span>Name</span>
                    <input
                      value={settings.name || ""}
                      onChange={(event) => patchSettings({ name: event.target.value })}
                      placeholder={`AMR ${settings.amrId || "1"}`}
                    />
                  </label>
                  <label className="mon-prop">
                    <span>{t("field.amr")}</span>
                    <AmrIdSelect
                      value={settings.amrId || "1"}
                      catalog={amrCatalog}
                      pickLabel={t("mon.pickAmr")}
                      emptyLabel={t("mon.noAmr")}
                      onPick={(amrId) => patchSettings({ amrId: amrId || "1" })}
                    />
                  </label>
                  <label className="mon-prop">
                    <span>{t("mon.pickFields")}</span>
                    <select
                      multiple
                      size={6}
                      value={settings.monitorFields || []}
                      onChange={(event) => {
                        const monitorFields = Array.from(event.target.selectedOptions).map((opt) => opt.value);
                        patchSettings({ monitorFields });
                      }}
                    >
                      {AMR_MONITOR_FIELD_OPTIONS.map((item) => (
                        <option key={item.key} value={item.key}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mon-prop mon-prop-check">
                    <span>{t("mon.showWindowStatus")}</span>
                    <input
                      type="checkbox"
                      checked={settings.showWindowStatus !== false}
                      onChange={(event) => patchSettings({ showWindowStatus: event.target.checked })}
                    />
                  </label>
                </>
              ) : isStartStopKind(settings.kind) ? (
                <>
                  <p className="mon-settings-empty">{t("tool.startstopHint")}</p>
                  <IconLibraryFields
                    imageSrc={settings.imageSrc}
                    onOpen={() => setIconLibraryOpen(true)}
                    onClear={() => patchSettings({ imageSrc: "", imageName: "" })}
                    t={t}
                  />
                </>
              ) : isCommandKind(settings.kind) ? (
                <>
                  <label className="mon-prop">
                    <span>{t("mon.buttonLabel")}</span>
                    <input
                      value={settings.text}
                      onChange={(event) => patchSettings({ text: event.target.value })}
                    />
                  </label>
                  <label className="mon-prop">
                    <span>{t("field.amr")}</span>
                    <AmrIdSelect
                      value={settings.amrId || "1"}
                      catalog={amrCatalog}
                      pickLabel={t("mon.pickAmr")}
                      emptyLabel={t("mon.noAmr")}
                      onPick={(amrId) => patchSettings({ amrId: amrId || "1" })}
                    />
                  </label>
                  <IconLibraryFields
                    imageSrc={settings.imageSrc}
                    onOpen={() => setIconLibraryOpen(true)}
                    onClear={() => patchSettings({ imageSrc: "", imageName: "" })}
                    t={t}
                  />
                </>
              ) : settings.kind === "battery" ? (
                <>
                  <label className="mon-prop">
                    <span>{t("mon.textIdle")}</span>
                    <input
                      value={settings.text}
                      onChange={(event) => patchSettings({ text: event.target.value })}
                    />
                  </label>
                  <label className="mon-prop">
                    <span>{t("field.amr")}</span>
                    <AmrIdSelect
                      value={settings.amrId || "1"}
                      catalog={amrCatalog}
                      pickLabel={t("mon.pickAmr")}
                      emptyLabel={t("mon.noAmr")}
                      onPick={(amrId) => patchSettings({ amrId: amrId || "1" })}
                    />
                  </label>
                  <p className="mon-settings-empty">{t("mon.everySecond")}</p>
                </>
              ) : settings.kind === "datetime" ? (
                <>
                  <label className="mon-prop">
                    <span>{t("mon.dateFormat")}</span>
                    <select
                      value={dateFormatOf(settings.dateFormat).id}
                      onChange={(event) => patchSettings({ dateFormat: event.target.value })}
                    >
                      {DATE_FORMATS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.id === "stack" ? t("mon.dateStack") : item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div
                    className="mon-date-sample"
                    style={{
                      color: toColorInput(settings.frontColor, toColorInput(defaultFrontColor(settings.kind), "#e8eef7")),
                    }}
                  >
                    {formatDatePattern(now, dateFormatOf(settings.dateFormat).pattern)
                      .split("\n")
                      .map((line, index) => (
                        <span key={index}>{line}</span>
                      ))}
                  </div>
                  <p className="mon-settings-empty">{t("mon.everySecond")}</p>
                </>
              ) : settings.kind === "line" || (isDrawKind(settings.kind) && settings.kind !== "note") ? (
                settings.kind === "pen" || settings.kind === "arrow" ? (
                  <label className="mon-prop">
                    <span>{t("mon.stroke")}</span>
                    <input
                      type="number"
                      min="1"
                      max="24"
                      value={settings.strokeWidth || 3}
                      onChange={(event) =>
                        patchSettings({ strokeWidth: Math.min(24, Math.max(1, Number(event.target.value) || 3)) })
                      }
                    />
                  </label>
                ) : null
              ) : (
                <label className="mon-prop">
                  <span>{t("mon.text")}</span>
                  {settings.kind === "note" ? (
                    <textarea
                      rows={3}
                      value={settings.text}
                      onChange={(event) => patchSettings({ text: event.target.value })}
                    />
                  ) : (
                    <input
                      value={settings.text}
                      onChange={(event) => patchSettings({ text: event.target.value })}
                    />
                  )}
                </label>
              )) : (
              <div className="mon-shape-editor">
                <div className="mon-shape-head">
                  <span
                    className={"mon-shape-swatch is-" + (settings.shape || defaultShape(settings.kind))}
                    style={{
                      background: toColorInput(settings.fillColor, toColorInput(defaultFillColor(settings.kind), "#12353a")),
                      borderColor: toColorInput(settings.borderColor, toColorInput(defaultBorderColor(settings.kind), "#5eead4")),
                      color: toColorInput(settings.frontColor, toColorInput(defaultFrontColor(settings.kind), "#e8eef7")),
                      borderRadius:
                        (settings.shape || defaultShape(settings.kind)) === "ellipse"
                          ? "50%"
                          : (settings.shape || defaultShape(settings.kind)) === "round"
                            ? `${Math.min(24, Number(settings.radius) || 8)}px`
                            : "4px",
                      transform: `rotate(${settings.rotation || 0}deg)`,
                    }}
                  >
                    Aa
                  </span>
                  <div>
                    <span className="mon-shape-kicker">{t("mon.shapeEditor")}</span>
                    <strong>{settingsLabel}</strong>
                  </div>
                </div>
                <div className="mon-shape-group">
                  <div className="mon-shape-group-title">{t("mon.shapeGeometry")}</div>
                  <label className="mon-prop">
                    <span>{t("mon.shape")}</span>
                    <select
                      value={settings.shape || defaultShape(settings.kind)}
                      onChange={(event) => patchSettings({ shape: event.target.value })}
                    >
                      <option value="rect">{t("mon.shapeRect")}</option>
                      <option value="round">{t("mon.shapeRound")}</option>
                      <option value="ellipse">{t("mon.shapeEllipse")}</option>
                    </select>
                  </label>
                  {settings.shape !== "ellipse" && settings.shape !== "rect" ? (
                    <label className="mon-prop">
                      <span>{t("mon.radius")}</span>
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
                    <span>{t("mon.rotate")}</span>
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
                      <span>{t("mon.width")}</span>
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
                      <span>{t("mon.height")}</span>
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
                </div>
                <div className="mon-shape-group">
                  <div className="mon-shape-group-title">{t("mon.shapeColors")}</div>
                  <div className="mon-shape-size">
                    <label className="mon-prop">
                      <span>{t("mon.fill")}</span>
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
                      <span>{t("mon.border")}</span>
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
                    <span>{t("mon.frontColor")}</span>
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
              )}
            </div>
            <div className="mon-settings-actions">
              <button
                className="btn btn-danger"
                type="button"
                onClick={() => {
                  onChange(widgets.filter((item) => item.id !== settings.id));
                  setSelectedIds((prev) => prev.filter((id) => id !== settings.id));
                  closeSettings();
                }}
              >
                {t("common.delete")}
              </button>
              <button className="btn btn-primary" type="button" onClick={saveSettings}>
                {t("common.save")}
              </button>
            </div>
            {iconLibraryOpen && usesIconLibrary(settings.kind) ? (
              <div
                className="mon-icon-library-pop"
                onClick={() => {
                  setIconLibraryOpen(false);
                  setWordlampLibraryIndex(-1);
                }}
              >
                <div
                  className="mon-icon-library"
                  role="dialog"
                  aria-label={settings.kind === "image" ? t("mon.imageLibrary") : t("mon.iconLibrary")}
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="mon-icon-library-head">
                    <span>{settings.kind === "image" ? t("mon.imageLibrary") : t("mon.iconLibrary")}</span>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      onClick={() => {
                        setIconLibraryOpen(false);
                        setWordlampLibraryIndex(-1);
                      }}
                    >
                      {t("common.close")}
                    </button>
                  </div>
                  {savedIcons.length ? (
                    <div className="mon-icon-library-grid">
                      {savedIcons.map((item) => {
                        const localName = widgets.find(
                          (widget) => widget.imageSrc === item.url && String(widget.imageName || "").trim()
                        )?.imageName;
                        const label = String(localName || item.name || "").trim();
                        const currentSrc =
                          settings.kind === "wordlamp"
                            ? settings.pictureMap?.[wordlampLibraryIndex]?.imageSrc
                            : settings.imageSrc;
                        const selected = currentSrc === item.url;
                        const pickImage = () => {
                          if (settings.kind === "wordlamp" && wordlampLibraryIndex >= 0) {
                            patchPictureRow(wordlampLibraryIndex, { imageSrc: item.url });
                          } else if (settings.kind === "image") {
                            patchSettings({ imageSrc: item.url });
                          } else {
                            patchSettings({ imageSrc: item.url, imageName: label });
                          }
                          setIconLibraryOpen(false);
                          setWordlampLibraryIndex(-1);
                        };
                        if (settings.kind === "image") {
                          return (
                            <div key={item.url} className={"mon-image-library-card" + (selected ? " is-on" : "")}>
                              <button
                                type="button"
                                className={"mon-icon-library-item" + (selected ? " is-on" : "")}
                                disabled={imageBusy}
                                onClick={pickImage}
                              >
                                <img src={item.url} alt="" />
                              </button>
                              <button
                                className="mon-image-library-delete"
                                type="button"
                                disabled={imageBusy}
                                aria-label={t("mon.deleteLibraryImage")}
                                onClick={() => askRemoveLibraryImage(item)}
                              >
                                {t("common.delete")}
                              </button>
                            </div>
                          );
                        }
                        return (
                          <button
                            key={item.url}
                            type="button"
                            className={"mon-icon-library-item" + (selected ? " is-on" : "")}
                            onClick={pickImage}
                          >
                            <img src={item.url} alt="" />
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mon-settings-empty">
                      {settings.kind === "image" ? t("mon.noLibraryImage") : t("mon.noLibraryIcon")}
                    </p>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {pendingLibraryDelete ? (
        <div className="mon-delete-overlay" role="presentation">
          <div className="mon-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="mon-delete-title">
            <div className="mon-delete-preview">
              <img src={pendingLibraryDelete.url} alt="" />
            </div>
            <p className="mon-delete-kicker">{t("mon.deleteConfirmKicker")}</p>
            <h3 id="mon-delete-title">{t("mon.deleteLibraryImage")}</h3>
            <p>{t("mon.deleteImageAsk")}</p>
            {imageError ? <p className="mon-delete-error">{imageError}</p> : null}
            <div className="mon-delete-actions">
              <button
                className="btn btn-ghost"
                type="button"
                disabled={imageBusy}
                onClick={() => {
                  setPendingLibraryDelete(null);
                  setImageError("");
                }}
              >
                {t("common.back")}
              </button>
              <button
                className="btn btn-danger"
                type="button"
                disabled={imageBusy}
                onClick={confirmRemoveLibraryImage}
              >
                {imageBusy ? t("mon.deleting") : t("common.delete")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {canEdit && contextMenu ? (
        <div
          className="mon-context"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button type="button" onClick={bringSelectedFront}>
            {t("mon.front")}
          </button>
          <button type="button" onClick={sendSelectedBack}>
            {t("mon.back")}
          </button>
          <span className="mon-context-split" />
          <button type="button" disabled={!selectedList().length} onClick={() => copySelected()}>
            {t("mon.copy")}
          </button>
          <button type="button" disabled={!selectedList().length} onClick={() => cutSelected()}>
            {t("mon.cut")}
          </button>
          <button type="button" disabled={!clipboardRef.current.length} onClick={() => pasteClipboard()}>
            {t("mon.paste")}
          </button>
          <span className="mon-context-split" />
          <button type="button" disabled={selectedList().length < 2} onClick={() => alignSelected("left")}>
            {t("mon.alignLeft")}
          </button>
          <button type="button" disabled={selectedList().length < 2} onClick={() => alignSelected("center")}>
            {t("mon.alignCenter")}
          </button>
          <button type="button" disabled={selectedList().length < 2} onClick={() => alignSelected("right")}>
            {t("mon.alignRight")}
          </button>
          <button type="button" disabled={selectedList().length < 2} onClick={() => alignSelected("top")}>
            {t("mon.alignTop")}
          </button>
          <button type="button" disabled={selectedList().length < 2} onClick={() => alignSelected("middle")}>
            {t("mon.alignMiddle")}
          </button>
          <button type="button" disabled={selectedList().length < 2} onClick={() => alignSelected("bottom")}>
            {t("mon.alignBottom")}
          </button>
          <button type="button" disabled={selectedList().length < 3} onClick={() => distributeSelected("h")}>
            {t("mon.distributeH")}
          </button>
          <button type="button" disabled={selectedList().length < 3} onClick={() => distributeSelected("v")}>
            {t("mon.distributeV")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
