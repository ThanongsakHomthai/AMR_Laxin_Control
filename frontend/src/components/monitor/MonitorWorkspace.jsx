import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getMapParks, getMapPoints, getOnlineAmr } from "@/services/mapService.js";
import { listMonitorPrograms, listMonitorWindows, listMonitorConWindowStatus, listMonitorConsoleLogs, setMonitorAutoStatus, listMonitorImages, uploadMonitorImage, deleteMonitorImage } from "@/services/monitorService.js";
import { listStatusIo } from "@/services/iotService.js";
import { useSite } from "@/hooks/useSite.js";
import { startPoll } from "@/utils/poll.js";
import { newId } from "@/utils/id.js";
import agvIcon from "@/assets/icons/agv_2.png";
import flashIcon from "@/assets/icons/auto-flash.png";
import { usePrefs } from "@/hooks/usePrefs.js";
import { CanvasControls } from "@/components/CanvasControls.jsx";
import { FilterSelect } from "@/components/FilterSelect.jsx";
import { normalizeAmrStatus, normalizeLoadStatus } from "@aitech/shared";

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
const MIN_BOARD = { w: 480, h: 320 };
const MAX_BOARD = { w: 4000, h: 3000 };
const MAP_PAD = 64;
const AUTO_LONG_SIDE = 1400;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;
const PASTE_OFFSET = 24;
const HIDDEN_REVEAL_MS = 2000;
const HIDDEN_ARM_MS = 3000;
const RUN_PAN_SLOP = 8;

function cropNumber(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function cropFields(input = {}) {
  return {
    cropMinX: cropNumber(input?.cropMinX),
    cropMaxX: cropNumber(input?.cropMaxX),
    cropMinY: cropNumber(input?.cropMinY),
    cropMaxY: cropNumber(input?.cropMaxY),
  };
}

function clampBoard(input = {}, fallback = DEFAULT_BOARD) {
  const w = Math.round(Number(input?.w));
  const h = Math.round(Number(input?.h));
  return {
    w: Number.isFinite(w) ? Math.min(MAX_BOARD.w, Math.max(MIN_BOARD.w, w)) : fallback.w,
    h: Number.isFinite(h) ? Math.min(MAX_BOARD.h, Math.max(MIN_BOARD.h, h)) : fallback.h,
    custom: Boolean(input?.custom),
    showPointLabels: input?.showPointLabels !== false && input?.show_point_labels !== false,
    showFrame: input?.showFrame !== false && input?.show_frame !== false,
    ...cropFields(input),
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
  { kind: "map", labelKey: "tool.map", hintKey: "tool.mapHint" },
  { kind: "button", label: "Button", hintKey: "tool.button" },
  { kind: "amrmonitor", label: "AMR monitor", hintKey: "tool.battery" },
  { kind: "datetime", label: "Date time", hintKey: "tool.datetime" },
  { kind: "windowlog", labelKey: "tool.windowlog", hintKey: "tool.windowlogHint" },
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

function toolHasDetail(kind) {
  return kind !== "note" && kind !== "rect" && kind !== "ellipse" && kind !== "line";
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
  map: { w: 360, h: 240 },
  button: { w: 120, h: 40 },
  amrmonitor: { w: 220, h: 140 },
  datetime: { w: 112, h: 54 },
  windowlog: { w: 320, h: 220 },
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
    <div className="mon-icon-pick">
      <button
        className={"mon-picture-thumb" + (imageSrc ? " has-image" : "")}
        type="button"
        aria-label={imageSrc ? t("mon.pickLibrary") : t("mon.noIcon")}
        onClick={onOpen}
      >
        {imageSrc ? (
          <img className="mon-picture-preview" src={imageSrc} alt="" />
        ) : (
          <span className="mon-picture-add" aria-hidden="true">+</span>
        )}
      </button>
      {imageSrc ? (
        <button className="btn btn-ghost" type="button" onClick={onClear}>
          {t("mon.clearIcon")}
        </button>
      ) : null}
    </div>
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
    <FilterSelect
      value={current}
      allowEmpty={allowEmpty || !current}
      placeholder={blankLabel}
      emptyLabel={blankLabel}
      options={options.map((item) => ({ value: item.id, label: item.label }))}
      onChange={(next) => onPick(String(next || "").trim())}
    />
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

function fontSizeDefault(kind) {
  if (kind === "map") return 12;
  if (kind === "datetime" || kind === "numeric") return 22;
  if (kind === "wordlamp") return 18;
  if (kind === "battery" || kind === "windowlog") return 12;
  return 13;
}

function fontSizeShown(widget) {
  const size = Math.round(Number(widget?.fontSize) || 0);
  if (size >= 8) return Math.min(96, size);
  return fontSizeDefault(widget?.kind);
}

function commitFontSize(value) {
  const size = Math.round(Number(value));
  if (!Number.isFinite(size)) return 13;
  return Math.min(96, Math.max(8, size));
}

const FONT_FAMILIES = {
  sans: 'system-ui, "Segoe UI", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, Consolas, monospace',
};

function fontLook(widget) {
  const style = {};
  const classes = [];
  const size = Math.round(Number(widget?.fontSize) || 0);
  if (size >= 8) {
    style["--mon-font-size"] = `${Math.min(96, size)}px`;
    classes.push("is-font-size");
  }
  const weight = Math.round(Number(widget?.fontBold) || 0);
  if (weight === 1 || weight === 2) {
    style["--mon-font-weight"] = weight === 1 ? "700" : "400";
    classes.push("is-font-weight");
  }
  if (widget?.fontItalic) {
    style["--mon-font-style"] = "italic";
    classes.push("is-font-style");
  }
  const deco = [widget?.fontUnderline ? "underline" : "", widget?.fontStrike ? "line-through" : ""].filter(Boolean).join(" ");
  if (deco) {
    style["--mon-font-deco"] = deco;
    classes.push("is-font-deco");
  }
  if (widget?.fontUpper) classes.push("is-font-upper");
  const align = widget?.fontAlign;
  if (align === "left" || align === "center" || align === "right") classes.push("is-font-align", "is-align-" + align);
  if (FONT_FAMILIES[widget?.fontFamily]) {
    style["--mon-font-family"] = FONT_FAMILIES[widget.fontFamily];
    classes.push("is-font-family");
  }
  const tracking = Math.round(Number(widget?.fontTracking) || 0);
  if (tracking) {
    style["--mon-font-tracking"] = `${Math.min(16, Math.max(-4, tracking))}px`;
    classes.push("is-font-tracking");
  }
  const leading = Math.round(Number(widget?.fontLeading) || 0);
  if (leading >= 80) {
    style["--mon-font-leading"] = String(Math.min(220, leading) / 100);
    classes.push("is-font-leading");
  }
  return { style, className: classes.join(" ") };
}

function fontPreviewStyle(widget) {
  const weight = Number(widget?.fontBold) === 1 ? 700 : Number(widget?.fontBold) === 2 ? 400 : 650;
  const deco = [widget?.fontUnderline ? "underline" : "", widget?.fontStrike ? "line-through" : ""].filter(Boolean).join(" ");
  const align = widget?.fontAlign === "left" || widget?.fontAlign === "right" ? widget.fontAlign : "center";
  const leading = Math.round(Number(widget?.fontLeading) || 0);
  const style = {
    fontSize: fontSizeShown(widget),
    fontWeight: weight,
    fontStyle: widget?.fontItalic ? "italic" : "normal",
    textDecoration: deco || "none",
    textAlign: align,
    fontFamily: FONT_FAMILIES[widget?.fontFamily] || "inherit",
    letterSpacing: `${Math.round(Number(widget?.fontTracking) || 0)}px`,
    lineHeight: leading >= 80 ? leading / 100 : 1.25,
    textTransform: widget?.fontUpper ? "uppercase" : "none",
  };
  if (widget?.kind === "map") {
    const color = mapTitleColorOf(widget.mapTitleColor);
    if (color) style.color = color;
  } else if (widget?.frontColor) {
    style.color = widget.frontColor;
  }
  return style;
}

function fontIsCustom(widget) {
  const kind = widget?.kind;
  const size = Math.round(Number(widget?.fontSize) || 0);
  const sizeCustom = kind === "text" ? size !== 13 : kind === "map" ? size !== 12 : size >= 8;
  const colorCustom =
    kind === "map"
      ? Boolean(mapTitleColorOf(widget?.mapTitleColor))
      : String(widget?.frontColor || "") !== String(defaultFrontColor(kind) || "");
  return (
    sizeCustom ||
    colorCustom ||
    Number(widget?.fontBold) > 0 ||
    Boolean(widget?.fontItalic || widget?.fontUnderline || widget?.fontStrike || widget?.fontUpper) ||
    Boolean(widget?.fontAlign || widget?.fontFamily) ||
    Boolean(Number(widget?.fontTracking) || 0) ||
    Math.round(Number(widget?.fontLeading) || 0) >= 80
  );
}

function fontResetPatch(kind) {
  return {
    fontSize: kind === "text" ? 13 : kind === "map" ? 12 : 0,
    fontBold: 0,
    fontItalic: false,
    fontUnderline: false,
    fontStrike: false,
    fontUpper: false,
    fontAlign: "",
    fontFamily: "",
    fontTracking: 0,
    fontLeading: 0,
    ...(kind === "map" ? { mapTitleColor: "" } : { frontColor: defaultFrontColor(kind) }),
  };
}

function mapTitleColorOf(value) {
  const raw = String(value || "").trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw)) return raw;
  if (/^rgba?\([^)]+\)$/.test(raw)) return raw;
  return "";
}

function isButtonOn(widget) {
  const value = widget?.on;
  return value === true || value === 1 || value === "1";
}

function cleanIdList(value) {
  if (!Array.isArray(value)) return null;
  return [...new Set(value.map((id) => String(id || "").trim()).filter(Boolean))];
}

function hideIdLists(widget) {
  const on = cleanIdList(widget?.hideIdsOn);
  const off = cleanIdList(widget?.hideIdsOff);
  if (on || off) return { on: on || [], off: off || [] };
  const legacy = cleanIdList(widget?.hideIds) || [];
  return widget?.hideWhen === "on" ? { on: legacy, off: [] } : { on: [], off: legacy };
}

function activeHideIds(widget) {
  const lists = hideIdLists(widget);
  return isButtonOn(widget) ? lists.on : lists.off;
}

function hideListsPatch(widget, side, ids) {
  const lists = hideIdLists(widget);
  const self = String(widget?.id || "");
  const next = [...new Set((ids || []).map((id) => String(id || "").trim()).filter((id) => id && id !== self))];
  const on = side === "on" ? next : lists.on;
  const off = side === "off" ? next : lists.off;
  return {
    hideIdsOn: on,
    hideIdsOff: off,
    hideIds: [...new Set([...on, ...off])],
  };
}

function isBoundButton(node) {
  return Boolean(node) && (node.kind === "button" || isCommandKind(node.kind) || isStartStopKind(node.kind));
}

function hiddenByButtons(widgets, running) {
  const set = new Set();
  if (!running) return set;
  const list = widgets || [];
  const byId = new Map(list.map((item) => [String(item.id), item]));

  for (const widget of list) {
    if (widget.kind !== "button" || widget.mode !== "hidden") continue;
    for (const id of activeHideIds(widget)) {
      const key = String(id || "").trim();
      if (key && key !== String(widget.id)) set.add(key);
    }
  }

  const queue = [...set];
  const seen = new Set(queue);
  while (queue.length) {
    const id = queue.shift();
    const node = byId.get(id);
    if (!node || node.kind !== "button" || node.mode !== "hidden") continue;
    const lists = hideIdLists(node);
    for (const childId of [...lists.on, ...lists.off]) {
      const key = String(childId || "").trim();
      if (!key || key === String(node.id) || seen.has(key)) continue;
      const child = byId.get(key);
      if (!isBoundButton(child)) continue;
      set.add(key);
      seen.add(key);
      queue.push(key);
    }
  }
  return set;
}

function nodeOptionLabel(item, t) {
  const tool = findMonitorTool(item.kind);
  const kind = (tool?.labelKey ? t(tool.labelKey) : tool?.label) || item.kind;
  return `${kind} · ${item.name || item.text || String(item.id || "").slice(0, 8)}`;
}

function rankNode(label, query) {
  const text = String(label || "").toLowerCase();
  const q = String(query || "").trim().toLowerCase();
  if (!q) return 0;
  if (text.startsWith(q)) return 1;
  const words = text.split(/[\s·,./_:-]+/);
  if (words.some((word) => word.startsWith(q))) return 2;
  if (text.includes(q)) return 3;
  return -1;
}

function HideNodePicker({ widgets, settings, onChange, t, picking = false, onTogglePick, onPickSide }) {
  const [side, setSide] = useState("on");
  const [query, setQuery] = useState("");
  const lists = hideIdLists(settings);
  const [sortBy, setSortBy] = useState(() => (hideIdLists(settings).on.length ? "selected" : "name"));
  const selected = new Set(side === "off" ? lists.off : lists.on);
  const options = (widgets || [])
    .filter((item) => item.id !== settings.id)
    .map((item) => ({ value: item.id, label: nodeOptionLabel(item, t) }));
  const querying = Boolean(String(query || "").trim());
  const shown = options
    .map((item) => ({ item, rank: rankNode(item.label, query) }))
    .filter((row) => row.rank >= 0)
    .sort((a, b) => {
      if (querying && a.rank !== b.rank) return a.rank - b.rank;
      if (!querying && sortBy === "selected") {
        const aOn = selected.has(a.item.value) ? 0 : 1;
        const bOn = selected.has(b.item.value) ? 0 : 1;
        if (aOn !== bOn) return aOn - bOn;
      }
      return a.item.label.localeCompare(b.item.label, undefined, { numeric: true, sensitivity: "base" });
    })
    .map((row) => row.item);

  function choose(nextSide) {
    setSide(nextSide);
    setQuery("");
    const count = (nextSide === "off" ? lists.off : lists.on).length;
    setSortBy(count ? "selected" : "name");
    if (picking) onPickSide?.(nextSide);
  }

  function toggle(id) {
    const current = side === "off" ? lists.off : lists.on;
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    const on = side === "on" ? next : lists.on;
    const off = side === "off" ? next : lists.off;
    onChange({
      hideIdsOn: on,
      hideIdsOff: off,
      hideIds: [...new Set([...on, ...off])],
    });
  }

  return (
    <div className="mon-hide-picker" onPointerDown={(event) => event.stopPropagation()}>
      <div className="mon-settings-tabs" role="tablist" aria-label={t("mon.hideWhen")}>
        <button
          type="button"
          className={"mon-settings-tab" + (side === "on" ? " is-on" : "")}
          onClick={() => choose("on")}
        >
          <span className="mon-settings-tab-kicker">ON</span>
          {t("mon.hideTabCount", { n: lists.on.length })}
        </button>
        <button
          type="button"
          className={"mon-settings-tab" + (side === "off" ? " is-on" : "")}
          onClick={() => choose("off")}
        >
          <span className="mon-settings-tab-kicker">OFF</span>
          {t("mon.hideTabCount", { n: lists.off.length })}
        </button>
      </div>
      <label className="mon-prop">
        <span className="mon-hide-sort-row">
          <span>{t("mon.pickNodes")}</span>
          <span className="mon-hide-sort" role="group" aria-label={t("mon.hideSort")}>
            <span className="mon-hide-sort-label">{t("mon.hideSort")}</span>
            <span className="mon-hide-sort-pills">
            <button
              type="button"
              className={sortBy === "name" ? " is-on" : ""}
              aria-pressed={sortBy === "name"}
              onClick={() => setSortBy("name")}
            >
              {t("mon.hideSortName")}
            </button>
            <button
              type="button"
              className={sortBy === "selected" ? " is-on" : ""}
              aria-pressed={sortBy === "selected"}
              onClick={() => setSortBy("selected")}
            >
              {t("mon.hideSortSelected")}
            </button>
            </span>
          </span>
        </span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("mon.hideFilter")}
        />
      </label>
      <div className="mon-hide-list" role="listbox" aria-multiselectable="true">
        {shown.length ? (
          shown.map((item) => {
            const on = selected.has(item.value);
            return (
              <label key={item.value} className={"mon-hide-item" + (on ? " is-on" : "")}>
                <input type="checkbox" checked={on} onChange={() => toggle(item.value)} />
                <span>{item.label}</span>
              </label>
            );
          })
        ) : (
          <p className="mon-settings-empty">{t("mon.hideNoMatch")}</p>
        )}
      </div>
      <button
        className={"btn btn-ghost mon-hide-pick-btn" + (picking ? " is-on" : "")}
        type="button"
        onClick={() => onTogglePick?.(side)}
      >
        {t("mon.hidePick")}
      </button>
      <p className="mon-settings-empty">
        {picking ? t("mon.hidePickHint") : side === "on" ? t("mon.hideOnHint") : t("mon.hideOffHint")}
      </p>
    </div>
  );
}

function buttonFaceName(widget, running) {
  const on = Boolean(running) && isButtonOn(widget);
  const picked = String((on ? widget?.nameOn : widget?.nameOff) || "").trim();
  if (picked) return picked;
  const fallback = String(widget?.text || "").trim();
  if (fallback) return fallback;
  return widget?.mode === "hidden" ? "Hidden" : "Button";
}

function buttonFaceIcon(widget, running) {
  const on = Boolean(running) && isButtonOn(widget);
  const side = String((on ? widget?.imageOn : widget?.imageOff) || "").trim();
  if (side) return side;
  return String(widget?.imageSrc || "").trim();
}

const BUTTON_ON_FILL = "#5eead4";

function ButtonFaceTabs({ settings, onChange, onOpenLibrary, t }) {
  const [side, setSide] = useState("off");
  const nameField = side === "on" ? "nameOn" : "nameOff";
  const iconField = side === "on" ? "imageOn" : "imageOff";
  const ownIcon = String(settings[iconField] || "").trim();
  const iconSrc = ownIcon || String(settings.imageSrc || "").trim();
  return (
    <div className="mon-hide-picker" onPointerDown={(event) => event.stopPropagation()}>
      <div className="mon-settings-tabs" role="tablist" aria-label={t("mon.buttonFace")}>
        <button
          type="button"
          className={"mon-settings-tab" + (side === "on" ? " is-on" : "")}
          onClick={() => setSide("on")}
        >
          ON
        </button>
        <button
          type="button"
          className={"mon-settings-tab" + (side === "off" ? " is-on" : "")}
          onClick={() => setSide("off")}
        >
          OFF
        </button>
      </div>
      <label className="mon-prop">
        <span>{t("mon.text")}</span>
        <input
          value={String(settings[nameField] || "")}
          onChange={(event) => onChange({ [nameField]: event.target.value })}
          placeholder={settings.text || (side === "on" ? "ON" : "OFF")}
        />
      </label>
      <IconLibraryFields
        imageSrc={iconSrc}
        onOpen={() => onOpenLibrary(side)}
        onClear={() => {
          const patch = { [iconField]: "" };
          if (!ownIcon) patch.imageSrc = "";
          onChange(patch);
        }}
        t={t}
      />
      {side === "on" ? (
        <label className="mon-prop">
          <span>{t("mon.fillOn")}</span>
          <div className="mon-color-row">
            <input
              type="color"
              value={pickerHex(settings.fillOn, BUTTON_ON_FILL)}
              onChange={(event) => onChange({ fillOn: event.target.value })}
            />
            <input
              value={shownColor(settings.fillOn, BUTTON_ON_FILL)}
              onChange={(event) => onChange({ fillOn: commitColorText(event.target.value) })}
              placeholder="none"
            />
          </div>
          <button
            className={"btn btn-ghost mon-color-none" + (isNoneColor(settings.fillOn) ? " is-on" : "")}
            type="button"
            onClick={() => onChange({ fillOn: "transparent" })}
          >
            {t("mon.colorNone")}
          </button>
        </label>
      ) : null}
      <p className="mon-settings-empty">
        {side === "on" ? t("mon.buttonFaceOn") : t("mon.buttonFaceOff")}
      </p>
    </div>
  );
}

function NodeIdentityFields({ settings, onChange, t, multiline = false }) {
  return (
    <>
      <label className="mon-prop">
        <span>{t("mon.nodeName")}</span>
        <input
          value={settings.name || ""}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder={t("mon.nodeNamePh")}
        />
      </label>
      <label className="mon-prop">
        <span>{t("mon.text")}</span>
        {multiline ? (
          <textarea
            rows={3}
            value={settings.text || ""}
            onChange={(event) => onChange({ text: event.target.value })}
          />
        ) : (
          <input
            value={settings.text || ""}
            onChange={(event) => onChange({ text: event.target.value })}
            placeholder={t("mon.nodeTextPh")}
          />
        )}
      </label>
    </>
  );
}

function DrawCaption({ text }) {
  const value = String(text || "").trim();
  if (!value) return null;
  return <span className="mon-draw-text">{value}</span>;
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

function SizeField({ label, value, min, onCommit }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => {
    setText(value == null ? "" : String(value));
  }, [value]);

  function commit() {
    const raw = String(text).trim();
    if (!raw) {
      setText(value == null ? "" : String(value));
      return;
    }
    const next = Math.round(Number(raw));
    if (!Number.isFinite(next)) {
      setText(value == null ? "" : String(value));
      return;
    }
    const sized = Math.max(min, next);
    onCommit(sized);
    setText(String(sized));
  }

  return (
    <label className="mon-prop">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </label>
  );
}

function minSize(kind) {
  if (kind === "pen" || kind === "arrow") return { w: 16, h: 16 };
  if (kind === "rect" || kind === "ellipse" || kind === "note") return { w: 24, h: 24 };
  if (kind === "line") return { w: 24, h: 2 };
  if (kind === "lamp") return { w: 20, h: 20 };
  if (kind === "image") return { w: 48, h: 36 };
  if (kind === "numeric") return { w: 64, h: 32 };
  if (kind === "windowlog") return { w: 180, h: 120 };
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
  if (kind === "windowlog") return theme === "light" ? "#f4f6fb" : "#101820";
  return "transparent";
}

function defaultBorderColor(kind, theme = currentTheme()) {
  if (hasDarkFill(kind)) return theme === "light" ? "#3b43e0" : "#5eead4";
  if (kind === "line" || kind === "pen" || kind === "arrow") return "transparent";
  if (kind === "rect" || kind === "ellipse" || kind === "note") return theme === "light" ? "#4d55f3" : "#5eead4";
  if (kind === "lamp" || kind === "image") return theme === "light" ? "#8e96ff" : "#64748b";
  if (kind === "windowlog") return theme === "light" ? "#4d55f3" : "#5eead4";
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

function parseCssColor(value) {
  const raw = String(value || "").trim();
  if (!raw || raw.toLowerCase() === "transparent" || raw.toLowerCase() === "none") return null;
  const hex = /^#/.test(raw) ? toColorInput(raw, "") : "";
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return {
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16),
      a: 1,
      hex,
    };
  }
  const rgba = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([0-9.]+)\s*)?\)$/i);
  if (!rgba) return null;
  const r = Math.min(255, Math.max(0, Number(rgba[1]) || 0));
  const g = Math.min(255, Math.max(0, Number(rgba[2]) || 0));
  const b = Math.min(255, Math.max(0, Number(rgba[3]) || 0));
  const a = rgba[4] == null ? 1 : Math.min(1, Math.max(0, Number(rgba[4]) || 0));
  return {
    r,
    g,
    b,
    a,
    hex: `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`,
  };
}

function colorWithAlpha(value, alpha, fallback) {
  const parsed = parseCssColor(value) || parseCssColor(fallback);
  if (!parsed) return "transparent";
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 100) / 100;
  if (a <= 0) return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, 0)`;
  if (a >= 1) return parsed.hex;
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${a})`;
}

function colorAlphaPercent(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "transparent" || raw === "none") return 0;
  const parsed = parseCssColor(value);
  if (!parsed) return 100;
  return Math.round(parsed.a * 100);
}

function pickerHex(value, fallback) {
  return parseCssColor(value)?.hex || toColorInput(fallback, "#12353a");
}

function paintColor(value, fallback) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "transparent" || raw === "none") return "transparent";
  const parsed = parseCssColor(value);
  if (!parsed) return fallback;
  if (parsed.a >= 1) return parsed.hex;
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${parsed.a})`;
}

function shownColor(value, fallback) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "transparent" || raw === "none") return "none";
  return value || fallback;
}

function isNoneColor(value) {
  const raw = String(value || "").trim().toLowerCase();
  return raw === "transparent" || raw === "none";
}

function commitColorText(value) {
  const raw = String(value || "").trim();
  if (!raw || raw.toLowerCase() === "none" || raw.toLowerCase() === "transparent") return "transparent";
  return raw;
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

function boxesIntersect(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function selectionBounds(list, ids) {
  const idSet = new Set(ids);
  const boxes = (list || []).filter((item) => idSet.has(item.id)).map(widgetBox);
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((item) => item.x));
  const y = Math.min(...boxes.map((item) => item.y));
  const right = Math.max(...boxes.map((item) => item.x + item.w));
  const bottom = Math.max(...boxes.map((item) => item.y + item.h));
  return { x, y, w: right - x, h: bottom - y };
}

function marqueeBox(x0, y0, x1, y1) {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    w: Math.abs(x1 - x0),
    h: Math.abs(y1 - y0),
  };
}

function savedGroupIds(list, widget) {
  const gid = String(widget?.groupId || "").trim();
  if (!gid) return [];
  const ids = (list || []).filter((item) => String(item.groupId || "").trim() === gid).map((item) => item.id);
  return ids.length > 1 ? ids : [];
}

function widgetGroups(list) {
  const map = new Map();
  for (const item of list || []) {
    const gid = String(item.groupId || "").trim();
    if (!gid) continue;
    const bucket = map.get(gid) || [];
    bucket.push(item);
    map.set(gid, bucket);
  }
  return [...map.entries()]
    .filter(([, items]) => items.length > 1)
    .map(([id, items]) => ({
      id,
      ids: items.map((item) => item.id),
      box: selectionBounds(items, items.map((item) => item.id)),
    }))
    .filter((group) => group.box);
}

function normalizeWidgetGroups(list) {
  const counts = new Map();
  for (const item of list || []) {
    const gid = String(item.groupId || "").trim();
    if (!gid) continue;
    counts.set(gid, (counts.get(gid) || 0) + 1);
  }
  return (list || []).map((item) => {
    const gid = String(item.groupId || "").trim();
    if (!gid || (counts.get(gid) || 0) > 1) return item;
    return { ...item, groupId: "" };
  });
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
    border:
      strokeOnly || (widget.kind === "map" && widget.showFrame === false) || isTransparentColor(border)
        ? "1px solid transparent"
        : `1px solid ${border}`,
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
  if (kind === "map") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 15l5-4 4 3 4-5 5 4" />
        <circle cx="8" cy="9" r="1.2" fill="currentColor" stroke="none" />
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
  if (kind === "windowlog") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 9h10M7 13h10M7 17h6" />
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
  const lists = hideIdLists(hidden);
  for (const id of [...lists.on, ...lists.off]) {
    const key = String(id || "").trim();
    if (!key || key === hidden.id) continue;
    const node = (widgets || []).find((item) => item.id === key);
    if (!node) continue;
    if (node.kind === "button" || isCommandKind(node.kind) || isStartStopKind(node.kind)) inner.add(key);
  }
  return [...inner];
}

function amrShownOffline(amrId, running, amrs, widgets) {
  if (!running) return false;
  const wanted = String(amrId || "").trim();
  if (!wanted) return false;
  const listed = (Array.isArray(amrs) ? amrs : []).find((item) => String(item.id) === wanted) || null;
  if (listed) return false;
  const saved = (widgets || []).some((item) => {
    if (item.kind !== "amrmonitor") return false;
    if (String(item.amrId || "1").trim() !== wanted) return false;
    const live = item.live;
    return Boolean(live) && String(live.amrId || live.id || "") === wanted;
  });
  return !saved;
}

function idsLockedByWindowLamps(widgets, running, ioStatus, windows, programs, amrs, conWindowRows) {
  const locked = new Set();
  const offline = new Set();
  if (!running) return { locked, offline };
  for (const lamp of widgets || []) {
    const hid = String(lamp.hiddenButtonId || "").trim();
    if (!isLampWindowBind(lamp) || !hid) continue;
    const lampOn = lampIsOn(lamp, ioStatus, windows, programs, amrs, conWindowRows);
    const amrOffline = amrShownOffline(lamp.amrId, running, amrs, widgets);
    if (!lampOn && !amrOffline) continue;
    const mark = (id) => {
      locked.add(id);
      if (amrOffline) offline.add(id);
    };
    mark(hid);
    for (const id of hiddenInnerButtonIds(widgets, hid)) mark(id);
  }
  return { locked, offline };
}

function amrIdsFromRows(rows) {
  return [...new Set((Array.isArray(rows) ? rows : []).map((row) => String(row.amrId || "").trim()).filter(Boolean))];
}

function amrLampMarks(widgets, running, ioStatus, windows, programs, amrs, conWindowRows) {
  const marks = new Map();
  if (!running) return marks;
  for (const lamp of widgets || []) {
    if (!isLampWindowBind(lamp)) continue;
    const id = String(lamp.amrId || "").trim();
    if (!id) continue;
    const on = lampIsOn(lamp, ioStatus, windows, programs, amrs, conWindowRows);
    if (on || marks.get(id) === "on") marks.set(id, "on");
    else if (!marks.has(id)) marks.set(id, "off");
  }
  return marks;
}

function amrBadgeNumber(amr) {
  const id = String(amr?.id || "").trim();
  const match = id.match(/(\d+)\s*$/);
  return match ? String(Number(match[1])) : id || "—";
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

const IMAGE_ADJUST_DEFAULTS = {
  imageBlur: 0,
  imageSharp: 0,
  imageBright: 100,
  imageContrast: 100,
  imageSaturate: 100,
  imageFade: 100,
  imageGray: 0,
};

const IMAGE_ADJUST_LIMITS = {
  imageBlur: [0, 24],
  imageSharp: [0, 100],
  imageBright: [0, 200],
  imageContrast: [0, 200],
  imageSaturate: [0, 200],
  imageFade: [0, 100],
  imageGray: [0, 100],
};

function imageAdjustValue(widget, key) {
  const n = Math.round(Number(widget?.[key]));
  if (!Number.isFinite(n)) return IMAGE_ADJUST_DEFAULTS[key];
  const [min, max] = IMAGE_ADJUST_LIMITS[key];
  return Math.min(max, Math.max(min, n));
}

function clampImageAdjust(key, value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return IMAGE_ADJUST_DEFAULTS[key];
  const [min, max] = IMAGE_ADJUST_LIMITS[key];
  return Math.min(max, Math.max(min, n));
}

function imageSharpFilterId(id, scope) {
  const safe = String(id || "img").replace(/[^A-Za-z0-9_-]/g, "");
  return `mon-sharp-${scope}-${safe}`;
}

function imageSharpKernel(amount) {
  const k = Math.max(0, Math.min(100, amount)) / 100;
  const edge = (-k).toFixed(3);
  const center = (1 + 4 * k).toFixed(3);
  return `0 ${edge} 0 ${edge} ${center} ${edge} 0 ${edge} 0`;
}

function imageFilterCss(widget, scope) {
  const blur = imageAdjustValue(widget, "imageBlur");
  const sharp = imageAdjustValue(widget, "imageSharp");
  const bright = imageAdjustValue(widget, "imageBright");
  const contrast = imageAdjustValue(widget, "imageContrast");
  const saturate = imageAdjustValue(widget, "imageSaturate");
  const gray = imageAdjustValue(widget, "imageGray");
  const parts = [];
  if (blur > 0) parts.push(`blur(${blur}px)`);
  if (bright !== 100) parts.push(`brightness(${bright}%)`);
  if (contrast !== 100) parts.push(`contrast(${contrast}%)`);
  if (saturate !== 100) parts.push(`saturate(${saturate}%)`);
  if (gray > 0) parts.push(`grayscale(${gray}%)`);
  if (sharp > 0) parts.push(`url(#${imageSharpFilterId(widget.id, scope)})`);
  return parts.join(" ");
}

function imageChanged(widget) {
  return Object.keys(IMAGE_ADJUST_DEFAULTS).some((key) => imageAdjustValue(widget, key) !== IMAGE_ADJUST_DEFAULTS[key]);
}

function FilteredImage({ widget, className, scope }) {
  const fade = imageAdjustValue(widget, "imageFade");
  const sharp = imageAdjustValue(widget, "imageSharp");
  const filter = imageFilterCss(widget, scope);
  return (
    <>
      {sharp > 0 ? (
        <svg className="mon-image-filter-def" aria-hidden="true" focusable="false">
          <filter id={imageSharpFilterId(widget.id, scope)} colorInterpolationFilters="sRGB">
            <feConvolveMatrix preserveAlpha="true" kernelMatrix={imageSharpKernel(sharp)} />
          </filter>
        </svg>
      ) : null}
      <img
        className={className}
        src={widget.imageSrc}
        alt=""
        draggable={false}
        style={{
          ...(filter ? { filter } : null),
          ...(fade < 100 ? { opacity: fade / 100 } : null),
        }}
      />
    </>
  );
}

function FontEditFields({ settings, onChange, t }) {
  const size = fontSizeShown(settings);
  const tracking = Math.round(Number(settings.fontTracking) || 0);
  const leading = Math.round(Number(settings.fontLeading) || 0);
  const map = settings.kind === "map";
  const color = map
    ? toColorInput(settings.mapTitleColor, "#e8eef7")
    : toColorInput(settings.frontColor, toColorInput(defaultFrontColor(settings.kind), "#e8eef7"));
  const align = settings.fontAlign || "";
  const marks = [
    ["fontBold", "mon.fontBold", "is-bold", Number(settings.fontBold) === 1],
    ["fontItalic", "mon.fontItalic", "is-italic", Boolean(settings.fontItalic)],
    ["fontUnderline", "mon.fontUnderline", "is-under", Boolean(settings.fontUnderline)],
    ["fontStrike", "mon.fontStrike", "is-strike", Boolean(settings.fontStrike)],
    ["fontUpper", "mon.fontUpper", "is-upper", Boolean(settings.fontUpper)],
  ];
  return (
    <>
      <div className="mon-font-preview" style={fontPreviewStyle(settings)}>
        {String(settings.text || "").trim() || "Aa"}
      </div>
      <div className="mon-font-tools" role="group" aria-label={t("mon.fontEdit")}>
        {marks.map(([key, label, cls, on]) => (
          <button
            key={key}
            className={"btn btn-ghost mon-font-tool " + cls + (on ? " is-on" : "")}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(key === "fontBold" ? { fontBold: on ? 2 : 1 } : { [key]: !on })}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className="mon-font-tools" role="group" aria-label={t("mon.fontAlign")}>
        {[
          ["left", "mon.fontLeft"],
          ["center", "mon.fontCenter"],
          ["right", "mon.fontRight"],
        ].map(([key, label]) => (
          <button
            key={key}
            className={"btn btn-ghost mon-font-tool" + (align === key ? " is-on" : "")}
            type="button"
            aria-pressed={align === key}
            onClick={() => onChange({ fontAlign: align === key ? "" : key })}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <label className="mon-prop">
        <span>{t("mon.fontFamily")}</span>
        <select value={settings.fontFamily || ""} onChange={(event) => onChange({ fontFamily: event.target.value })}>
          <option value="">{t("mon.fontFamilyAuto")}</option>
          <option value="sans">{t("mon.fontSans")}</option>
          <option value="serif">{t("mon.fontSerif")}</option>
          <option value="mono">{t("mon.fontMono")}</option>
        </select>
      </label>
      <label className="mon-prop">
        <span>{t("mon.fontSize")}</span>
        <div className="mon-font-size-row">
          <input
            type="range"
            min="8"
            max="96"
            value={size}
            onChange={(event) => onChange({ fontSize: commitFontSize(event.target.value) })}
          />
          <input
            type="number"
            min="8"
            max="96"
            value={size}
            onChange={(event) => onChange({ fontSize: commitFontSize(event.target.value) })}
          />
        </div>
      </label>
      <label className="mon-prop">
        <span>{t("mon.fontTracking", { n: tracking })}</span>
        <div className="mon-font-size-row">
          <input
            type="range"
            min="-4"
            max="16"
            value={tracking}
            onChange={(event) => onChange({ fontTracking: Math.min(16, Math.max(-4, Math.round(Number(event.target.value) || 0))) })}
          />
          <input
            type="number"
            min="-4"
            max="16"
            value={tracking}
            onChange={(event) => onChange({ fontTracking: Math.min(16, Math.max(-4, Math.round(Number(event.target.value) || 0))) })}
          />
        </div>
      </label>
      <label className="mon-prop">
        <span>{leading >= 80 ? t("mon.fontLeading", { n: leading }) : t("mon.fontLeading", { n: t("mon.fontAuto") })}</span>
        <div className="mon-font-size-row">
          <input
            type="range"
            min="0"
            max="200"
            step="10"
            value={leading >= 80 ? leading : 0}
            onChange={(event) => {
              const next = Math.round(Number(event.target.value) || 0);
              onChange({ fontLeading: next >= 80 ? Math.min(200, next) : 0 });
            }}
          />
          <input
            type="number"
            min="0"
            max="200"
            value={leading >= 80 ? leading : 0}
            onChange={(event) => {
              const next = Math.round(Number(event.target.value) || 0);
              onChange({ fontLeading: next >= 80 ? Math.min(200, next) : 0 });
            }}
          />
        </div>
      </label>
      <label className="mon-prop">
        <span>{map ? t("mon.mapTitleColor") : t("mon.frontColor")}</span>
        <div className="mon-color-row">
          <input
            type="color"
            value={color}
            onChange={(event) => onChange(map ? { mapTitleColor: event.target.value } : { frontColor: event.target.value })}
          />
          <input
            value={map ? settings.mapTitleColor || "" : settings.frontColor || defaultFrontColor(settings.kind)}
            onChange={(event) => onChange(map ? { mapTitleColor: event.target.value } : { frontColor: event.target.value })}
            placeholder={map ? t("mon.mapTitleColorAuto") : "#e8eef7"}
          />
        </div>
      </label>
      {fontIsCustom(settings) ? (
        <button className="btn btn-ghost" type="button" onClick={() => onChange(fontResetPatch(settings.kind))}>
          {t("mon.fontReset")}
        </button>
      ) : null}
    </>
  );
}

function ImageAdjustFields({ settings, onChange, t }) {
  const rows = [
    ["imageBlur", "mon.imageBlur", 0, 24],
    ["imageSharp", "mon.imageSharp", 0, 100],
    ["imageContrast", "mon.imageContrast", 0, 200],
    ["imageBright", "mon.imageBright", 0, 200],
    ["imageSaturate", "mon.imageSaturate", 0, 200],
    ["imageFade", "mon.imageFade", 0, 100],
    ["imageGray", "mon.imageGray", 0, 100],
  ];
  return (
    <>
      {rows.map(([key, label, min, max]) => {
        const value = imageAdjustValue(settings, key);
        return (
          <label className="mon-prop" key={key}>
            <span>{t(label, { n: value })}</span>
            <div className="mon-delay-row">
              <input
                type="range"
                min={min}
                max={max}
                value={value}
                onChange={(event) => onChange({ [key]: clampImageAdjust(key, event.target.value) })}
              />
              <input
                type="number"
                min={min}
                max={max}
                value={value}
                onChange={(event) => onChange({ [key]: clampImageAdjust(key, event.target.value) })}
              />
            </div>
          </label>
        );
      })}
      {imageChanged(settings) ? (
        <button className="btn btn-ghost" type="button" onClick={() => onChange({ ...IMAGE_ADJUST_DEFAULTS })}>
          {t("mon.imageAdjustReset")}
        </button>
      ) : null}
    </>
  );
}

function createWidget(kind, x, y, widgets = []) {
  const size = SIZES[kind] || { w: 80, h: 32 };
  return {
    id: newId(),
    groupId: "",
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
    hideIdsOn: [],
    hideIdsOff: [],
    hideWhen: "off",
    nameOn: "",
    nameOff: "",
    imageOn: "",
    imageOff: "",
    fillOn: "",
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
    fontSize: kind === "text" ? 13 : kind === "map" ? 12 : 0,
    fontBold: 0,
    fontItalic: false,
    fontUnderline: false,
    fontStrike: false,
    fontUpper: false,
    fontAlign: "",
    fontFamily: "",
    fontTracking: 0,
    fontLeading: 0,
    showMapName: kind === "map",
    showFrame: kind === "map",
    mapTitleColor: "",
    amrId: needsAmrId(kind) ? "1" : "",
    points: [],
    strokeWidth: isDrawKind(kind) ? 3 : 0,
    cropMinX: "",
    cropMaxX: "",
    cropMinY: "",
    cropMaxY: "",
    showPointLabels: kind === "map",
    ...(kind === "image" ? IMAGE_ADJUST_DEFAULTS : {}),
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

function mapInset(mapW, mapH, pad) {
  return Math.min(pad, Math.max(8, Math.floor(Math.min(mapW, mapH) / 2) - 12));
}

function toScreenFromBounds(bounds, x, y, mapW, mapH, pad = MAP_PAD) {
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
  const inset = mapInset(mapW, mapH, pad);
  const scale = Math.min((mapW - inset * 2) / (maxX - minX), (mapH - inset * 2) / (maxY - minY));
  return {
    x: inset + (x - minX) * scale,
    y: mapH - inset - (y - minY) * scale,
  };
}

function toWorldFromScreen(bounds, sx, sy, mapW, mapH, pad = MAP_PAD) {
  if (!bounds) return null;
  let { minX, maxX, minY, maxY } = bounds;
  if (minX === maxX) {
    minX -= 1;
    maxX += 1;
  }
  if (minY === maxY) {
    minY -= 1;
    maxY += 1;
  }
  const inset = mapInset(mapW, mapH, pad);
  const scale = Math.min((mapW - inset * 2) / (maxX - minX), (mapH - inset * 2) / (maxY - minY));
  if (!Number.isFinite(scale) || scale === 0) return null;
  return {
    x: minX + (sx - inset) / scale,
    y: minY + (mapH - inset - sy) / scale,
  };
}

function roundCoord(value) {
  return Math.round(value * 1000) / 1000;
}

function cropFromPixels(x0, y0, x1, y1, bounds, width, height, pad) {
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  const top = Math.min(y0, y1);
  const bottom = Math.max(y0, y1);
  if (right - left < 8 || bottom - top < 8) return null;
  const a = toWorldFromScreen(bounds, left, bottom, width, height, pad);
  const b = toWorldFromScreen(bounds, right, top, width, height, pad);
  if (!a || !b) return null;
  return {
    cropMinX: roundCoord(Math.min(a.x, b.x)),
    cropMaxX: roundCoord(Math.max(a.x, b.x)),
    cropMinY: roundCoord(Math.min(a.y, b.y)),
    cropMaxY: roundCoord(Math.max(a.y, b.y)),
  };
}

function cropScreenBox(source, bounds, width, height, pad) {
  const minX = cropNumber(source?.cropMinX);
  const maxX = cropNumber(source?.cropMaxX);
  const minY = cropNumber(source?.cropMinY);
  const maxY = cropNumber(source?.cropMaxY);
  if (![minX, maxX, minY, maxY].every((n) => n != null) || !(maxX > minX) || !(maxY > minY) || !bounds) return null;
  const a = toScreenFromBounds(bounds, minX, maxY, width, height, pad);
  const b = toScreenFromBounds(bounds, maxX, minY, width, height, pad);
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}

function CropRect({ box, active = false }) {
  if (!box || !(box.w > 1) || !(box.h > 1)) return null;
  return (
    <div
      className={"mon-crop-rect" + (active ? " is-active" : "")}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
    />
  );
}

function boardSizeForBounds(bounds, fallback = DEFAULT_BOARD) {
  if (!bounds) return clampBoard({ ...fallback, custom: false });
  const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-6, bounds.maxY - bounds.minY);
  const aspect = spanX / spanY;
  if (aspect >= 1) {
    return clampBoard({
      w: AUTO_LONG_SIDE,
      h: Math.round(AUTO_LONG_SIDE / aspect),
      custom: false,
      showPointLabels: fallback.showPointLabels !== false,
      showFrame: fallback.showFrame !== false,
      ...cropFields(fallback),
    });
  }
  return clampBoard({
    w: Math.round(AUTO_LONG_SIDE * aspect),
    h: AUTO_LONG_SIDE,
    custom: false,
    showPointLabels: fallback.showPointLabels !== false,
    showFrame: fallback.showFrame !== false,
    ...cropFields(fallback),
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

function viewBounds(full, crop) {
  const next = {
    minX: crop?.minX ?? full?.minX,
    maxX: crop?.maxX ?? full?.maxX,
    minY: crop?.minY ?? full?.minY,
    maxY: crop?.maxY ?? full?.maxY,
  };
  if (![next.minX, next.maxX, next.minY, next.maxY].every((n) => Number.isFinite(n))) return full;
  if (!(next.maxX > next.minX) || !(next.maxY > next.minY)) return full;
  return next;
}

function insideWindow(x, y, bounds) {
  if (!bounds) return true;
  return x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY;
}

function mapWorldBounds(mapPoints, amrs, running) {
  const alignedAmrs = (Array.isArray(amrs) ? amrs : [])
    .map((amr) => alignToBoard(amr, mapPoints))
    .filter(Boolean);
  const routeWorld = running
    ? alignedAmrs.flatMap((amr) =>
        collectRoutePoints(amr.unFinishRoute)
          .map((point) => alignToBoard(point, mapPoints))
          .filter(Boolean)
      )
    : [];
  return {
    alignedAmrs,
    full: expandBounds(null, [...mapPoints, ...(running ? alignedAmrs : []), ...routeWorld]),
  };
}

function projectMap(mapPoints, amrs, running, bounds, width, height, pad = MAP_PAD) {
  const alignedAmrs = (Array.isArray(amrs) ? amrs : [])
    .map((amr) => alignToBoard(amr, mapPoints))
    .filter(Boolean);
  const points = (mapPoints || [])
    .filter((point) => insideWindow(point.x, point.y, bounds))
    .map((point, index) => {
      const screen = toScreenFromBounds(bounds, point.x, point.y, width, height, pad);
      return { ...point, sx: screen.x, sy: screen.y, key: point.code || `${point.x},${point.y},${index}` };
    });
  const markers = running
    ? alignedAmrs
        .filter((amr) => insideWindow(amr.x, amr.y, bounds))
        .map((amr) => {
          const screen = toScreenFromBounds(bounds, amr.x, amr.y, width, height, pad);
          return { ...amr, sx: screen.x, sy: screen.y };
        })
    : [];
  const routes = running
    ? alignedAmrs
        .map((amr) => {
          const path = collectRoutePoints(amr.unFinishRoute)
            .map((point) => alignToBoard(point, mapPoints))
            .filter(Boolean);
          if (Number.isFinite(amr.x) && Number.isFinite(amr.y)) {
            const first = path[0];
            if (!first || Math.abs(first.x - amr.x) > 0.05 || Math.abs(first.y - amr.y) > 0.05) {
              path.unshift({ x: amr.x, y: amr.y });
            }
          }
          if (path.length < 2) return null;
          if (!path.some((point) => insideWindow(point.x, point.y, bounds))) return null;
          const d = path
            .map((point) => toScreenFromBounds(bounds, point.x, point.y, width, height, pad))
            .map((point, index) => `${index ? "L" : "M"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
            .join(" ");
          return d ? { id: amr.id, d } : null;
        })
        .filter(Boolean)
    : [];
  return { points, amrs: markers, routes };
}

function MapMarker({ amr, lampMarks }) {
  const id = String(amr.id || "").trim();
  const mark = lampMarks?.get?.(id) || "";
  return (
    <div
      className={"mon-amr" + (mark === "on" ? " is-on" : mark === "off" ? " is-off" : "")}
      style={{ left: amr.sx, top: amr.sy }}
      title={`${amr.name || amr.id} (${amr.x}, ${amr.y})`}
    >
      <img className="mon-amr-icon" src={agvIcon} alt="" style={{ transform: `rotate(${amr.theta}rad)` }} />
      <span className="mon-amr-tag">
        <span className="mon-amr-kicker">AMR</span>
        <span className="mon-amr-num">{amrBadgeNumber(amr)}</span>
      </span>
    </div>
  );
}

function MapScene({ scene, width, height, showLabels, pointWord, floatMarkers, lampMarks }) {
  return (
    <>
      <div className="mon-map-clip">
        {scene.points.map((point) => (
          <div
            key={point.key}
            className={"mon-park" + (point.isPark ? "" : " is-vertex")}
            style={{ left: point.sx, top: point.sy }}
            title={`${point.code || pointWord} (${point.x}, ${point.y})`}
          >
            <span className="mon-park-dot" />
            {showLabels && point.code ? <span className="mon-park-code">{point.code}</span> : null}
          </div>
        ))}
        {scene.routes.length ? (
          <svg className="mon-route-layer" width={width} height={height} aria-hidden="true">
            {scene.routes.map((route) => (
              <path key={route.id} className="mon-route-line" d={route.d} />
            ))}
          </svg>
        ) : null}
        {floatMarkers ? null : scene.amrs.map((amr) => <MapMarker key={amr.id} amr={amr} lampMarks={lampMarks} />)}
      </div>
      {floatMarkers ? scene.amrs.map((amr) => <MapMarker key={amr.id} amr={amr} lampMarks={lampMarks} />) : null}
    </>
  );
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

function pressAfterSlide(event, fire, slideRef) {
  if (event.button != null && event.button !== 0) return;
  event.stopPropagation();
  const pointerId = event.pointerId;
  const sx = event.clientX;
  const sy = event.clientY;
  let moved = false;
  const move = (ev) => {
    if (ev.pointerId !== pointerId) return;
    if (Math.hypot(ev.clientX - sx, ev.clientY - sy) >= RUN_PAN_SLOP) moved = true;
  };
  const end = (ev) => {
    if (ev.pointerId !== pointerId) return;
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
    if (moved || slideRef?.current) return;
    fire();
  };
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);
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

function consoleLogParts(row) {
  const date = new Date(row?.createdAt || "");
  const time = Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleTimeString("th-TH", { hour12: false });
  return {
    time,
    kind: String(row?.kind || "").trim(),
    message: String(row?.message || ""),
  };
}

function consoleKindClass(kind) {
  const token = String(kind || "").trim().toLowerCase();
  if (token === "error" || token === "err" || token === "fail") return "is-error";
  if (token === "warn" || token === "warning") return "is-warn";
  if (token === "iot") return "is-iot";
  if (token === "info" || token === "ok") return "is-info";
  return token ? "is-other" : "";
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
  consoleLines = {},
  consoleExpanded = false,
  onToggleConsole,
  buttonsLocked = false,
  hiddenArming = false,
  lockTitle = "",
  lockPop = "",
  slideRef = null,
  mapPoints = [],
  cropping = false,
  cropPreview = null,
  lampMarks = null,
}) {
  const { t } = usePrefs();
  if (widget.kind === "map") {
    const world = mapWorldBounds(mapPoints, amrs, running);
    const cropped = viewBounds(world.full, {
      minX: cropNumber(widget.cropMinX),
      maxX: cropNumber(widget.cropMaxX),
      minY: cropNumber(widget.cropMinY),
      maxY: cropNumber(widget.cropMaxY),
    });
    const bounds = cropped || world.full;
    const scene = projectMap(mapPoints, amrs, running, bounds, widget.w, widget.h, 16);
    const dragging = cropPreview?.id === widget.id;
    return (
      <>
        <MapScene
          scene={scene}
          width={widget.w}
          height={widget.h}
          showLabels={widget.showPointLabels !== false}
          pointWord={t("mon.point")}
          floatMarkers={false}
          lampMarks={lampMarks}
        />
        {dragging ? <CropRect box={cropPreview} active /> : null}
        {widget.showMapName !== false && String(widget.text || "").trim() ? (
          <span
            className="mon-map-name"
            style={mapTitleColorOf(widget.mapTitleColor) ? { color: mapTitleColorOf(widget.mapTitleColor) } : undefined}
          >
            {String(widget.text || "").trim()}
          </span>
        ) : null}
      </>
    );
  }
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
    const wanted = String(widget.amrId || "1").trim();
    const listed = (Array.isArray(amrs) ? amrs : []).find((item) => String(item.id) === wanted) || null;
    const saved = widget.live && String(widget.live.amrId || widget.live.id || "") === wanted ? widget.live : null;
    const data = live ? listed || saved || null : pickAmr(amrs, widget.amrId);
    const offline = live && !data;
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
    const charging = live && !offline && Boolean(widget.charging);
    return (
      <div className={"mon-amr-monitor" + (live ? " is-live" : "") + (charging ? " is-charging" : "") + (offline ? " is-offline" : "")}>
        <div className="mon-amr-monitor-head">
          <span className="mon-amr-monitor-kicker">AMR monitor</span>
          <div className="mon-amr-monitor-title">{widget.text || widget.name || `AMR ${widget.amrId || "1"}`}</div>
        </div>
        {offline ? (
          <div className="mon-amr-offline">
            <strong>OFFLINE</strong>
          </div>
        ) : rows.length ? (
          <div className="mon-amr-monitor-grid">
            {rows.map((row) => (
              <div key={row.key} className={"mon-amr-monitor-row is-" + row.key}>
                <span>{row.label}</span>
                <strong className={amrMonitorValueClass(row.key, row.value)}>{row.value}</strong>
              </div>
            ))}
          </div>
        ) : null}
        {!offline && widget.showWindowStatus ? (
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
        {charging ? (
          <div className="mon-amr-charge" aria-label={t("mon.charging")}>
            <span className="mon-amr-charge-ring" aria-hidden="true" />
            <span className="mon-amr-charge-ring is-late" aria-hidden="true" />
            <img className="mon-amr-charge-icon" src={flashIcon} alt="" draggable={false} />
            <strong>{t("mon.charging")}</strong>
          </div>
        ) : null}
      </div>
    );
  }
  if (widget.kind === "text") {
    return (
      <span className="mon-text">{widget.text || "Text"}</span>
    );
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
    const label = String(widget.text || "").trim() || (programBound ? widget.programName : "");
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
      <span className="mon-image-frame">
        <FilteredImage
          widget={widget}
          scope="node"
          className={"mon-image" + (widget.mode === "cover" ? " is-cover" : "")}
        />
      </span>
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
          pressAfterSlide(event, () => onCommand?.(widget), slideRef);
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
          pressAfterSlide(event, () => onCommand?.(widget), slideRef);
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
    const iconSrc = buttonFaceIcon(widget, live);
    const onNow = live && Boolean(widget.on);
    const fillOn = String(widget.fillOn || "").trim();
    const onFillNone = isNoneColor(fillOn);
    const onFillCustom = onNow && fillOn && !onFillNone;
    return (
      <button
        className={
          "mon-button" +
          (onNow ? " is-on" : "") +
          (onNow && onFillNone ? " is-on-plain" : "") +
          (iconSrc ? " has-icon" : "") +
          (hiddenMode ? " is-hidden-mode" : "") +
          (hiddenArming ? " is-arming" : "") +
          (buttonsLocked ? " is-lock-pop" : "")
        }
        style={{
          ...(hiddenArming ? { "--mon-arm-ms": `${HIDDEN_ARM_MS}ms` } : {}),
          ...(onFillCustom
            ? {
                background: paintColor(fillOn, BUTTON_ON_FILL),
                boxShadow: "none",
                color: readableFrontColor("#041016", fillOn, "button"),
              }
            : {}),
        }}
        type="button"
        disabled={!live || buttonsLocked || hiddenArming}
        title={
          buttonsLocked
            ? lockTitle || t("mon.lockedTemp")
            : hiddenArming
              ? t("mon.hiddenArm", { name: widget.name || "Hidden" })
            : hiddenMode
            ? t("mon.hiddenTitle", {
                name: widget.name || "Hidden",
                on: hideIdLists(widget).on.length,
                off: hideIdLists(widget).off.length,
              })
            : widget.mode === "set"
              ? `${widget.name || "Set"} · ${widget.setValue || "0"}`
              : delayMode
              ? t("mon.buttonDelay", { name: widget.name || "Button", sec: delaySec })
              : widget.name || "Button"
        }
        onPointerDown={(event) => {
          if (!live || buttonsLocked || hiddenArming) return;
          pressAfterSlide(event, () => onSetOn?.(delayMode ? true : !widget.on), slideRef);
        }}
      >
        {iconSrc ? (
          <img className="mon-button-icon" src={iconSrc} alt="" draggable={false} />
        ) : (
          buttonFaceName(widget, live)
        )}
        <ButtonLockPop show={buttonsLocked || hiddenArming} label={hiddenArming ? t("mon.hiddenArmShort") : lockPop} />
      </button>
    );
  }
  if (widget.kind === "windowlog") {
    const live = Boolean(running);
    const name = String(widget.windowName || "").trim();
    const rows = Array.isArray(consoleLines[name]) ? consoleLines[name] : [];
    const shown = consoleExpanded ? rows : rows.slice(0, 10);
    return (
      <div className={"mon-window-log" + (live ? " is-live" : "")}>
        <div className="mon-window-log-head">
          <span className="mon-window-log-live" aria-hidden="true" />
          <strong className="mon-window-log-name">{name || t("mon.pickWindow")}</strong>
          {live ? (
            <label className={"mon-window-log-check" + (consoleExpanded ? " is-on" : "")} onPointerDown={(event) => event.stopPropagation()}>
              <input
                type="checkbox"
                checked={Boolean(consoleExpanded)}
                onChange={() => onToggleConsole?.(widget.id)}
              />
              <span className="mon-window-log-switch" aria-hidden="true" />
              <span>{t("mon.consoleAll")}</span>
            </label>
          ) : (
            <span className="mon-window-log-wait">{t("mon.waitRun")}</span>
          )}
        </div>
        <div className={"mon-window-log-list" + (live && consoleExpanded ? " is-scroll" : "")}>
          {!live ? (
            <div className="mon-window-log-empty">{name ? t("mon.consoleHint") : t("mon.pickWindow")}</div>
          ) : !name ? (
            <div className="mon-window-log-empty">{t("mon.pickWindow")}</div>
          ) : !shown.length ? (
            <div className="mon-window-log-empty">{t("mon.consoleEmpty")}</div>
          ) : (
            shown.map((row, index) => {
              const parts = consoleLogParts(row);
              return (
                <div
                  key={row.id || `${index}-${row.createdAt}`}
                  className={"mon-window-log-line " + consoleKindClass(parts.kind)}
                  title={parts.message}
                >
                  {parts.time ? <span className="mon-window-log-time">{parts.time}</span> : null}
                  {parts.kind ? <span className="mon-window-log-kind">{parts.kind}</span> : null}
                  <span className="mon-window-log-msg">{parts.message}</span>
                </div>
              );
            })
          )}
        </div>
      </div>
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
      <>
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
      <DrawCaption text={widget.text} />
      </>
    );
  }
  if (widget.kind === "arrow") {
    const pts = Array.isArray(widget.points) && widget.points.length >= 2 ? widget.points : [{ x: 0.05, y: 0.5 }, { x: 0.95, y: 0.5 }];
    const a = pts[0];
    const b = pts[pts.length - 1];
    return (
      <>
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
      <DrawCaption text={widget.text} />
      </>
    );
  }
  if (widget.kind === "note") {
    return <span className="mon-note">{widget.text || "Note"}</span>;
  }
  if (widget.kind === "rect" || widget.kind === "ellipse") {
    return (
      <>
        <span className="mon-shape" />
        <DrawCaption text={widget.text} />
      </>
    );
  }
  return (
    <>
      <span className="mon-line" />
      <DrawCaption text={widget.text} />
    </>
  );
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
  const [hidePickSide, setHidePickSide] = useState("");
  const [hidePreviewIds, setHidePreviewIds] = useState(null);
  const [settingsTab, setSettingsTab] = useState("tool");
  const [imageAdjustOpen, setImageAdjustOpen] = useState(false);
  const [fontEditOpen, setFontEditOpen] = useState(false);
  const [savedIcons, setSavedIcons] = useState([]);
  const [iconLibraryOpen, setIconLibraryOpen] = useState(false);
  const [wordlampLibraryIndex, setWordlampLibraryIndex] = useState(-1);
  const [iconFaceSide, setIconFaceSide] = useState("");
  const [contextMenu, setContextMenu] = useState(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageBusyLabel, setImageBusyLabel] = useState("");
  const [imageError, setImageError] = useState("");
  const [pendingLibraryDelete, setPendingLibraryDelete] = useState(null);
  const [ioStatus, setIoStatus] = useState([]);
  const [windows, setWindows] = useState([]);
  const [conWindowRows, setConWindowRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [consoleWindows, setConsoleWindows] = useState([]);
  const [consoleLines, setConsoleLines] = useState({});
  const [consoleExpanded, setConsoleExpanded] = useState({});
  const [consoleTick, setConsoleTick] = useState(0);
  const consoleExpandedRef = useRef(consoleExpanded);
  consoleExpandedRef.current = consoleExpanded;
  const [now, setNow] = useState(() => new Date());
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [panning, setPanning] = useState(false);
  const [drawTool, setDrawTool] = useState("");
  const [drawPreview, setDrawPreview] = useState(null);
  const [cropping, setCropping] = useState(false);
  const [cropPreview, setCropPreview] = useState(null);
  const [cropTargetId, setCropTargetId] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [drawingOpen, setDrawingOpen] = useState(false);
  const viewportRef = useRef(null);
  const boardRef = useRef(null);
  const drawRef = useRef(null);
  const cropRef = useRef(null);
  const cropTargetRef = useRef("");
  const panRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const dragRef = useRef(null);
  const marqueeRef = useRef(null);
  const hideMarqueeRef = useRef(null);
  const settingsDraftRef = useRef(settingsDraft);
  const hidePickSideRef = useRef(hidePickSide);
  const [marquee, setMarquee] = useState(null);
  const resizeRef = useRef(null);
  const boardResizeRef = useRef(null);
  const rotateRef = useRef(null);
  const lastClickRef = useRef({ id: "", at: 0, moved: false });
  const clipboardRef = useRef([]);
  const delayTimersRef = useRef(new Map());
  const hiddenArmTimersRef = useRef(new Map());
  const [hiddenArm, setHiddenArm] = useState({});
  const [revealUntil, setRevealUntil] = useState(() => new Map());
  const prevHiddenRef = useRef(new Set());
  const onStatusRef = useRef(onStatus);
  const onCountRef = useRef(onCount);
  const numericPrevRef = useRef(new Map());
  const viewRef = useRef({ zoom: 1, pan: { x: 24, y: 24 } });
  const runPointersRef = useRef(new Map());
  const pinchRef = useRef(null);
  const slideRef = useRef(false);
  const blockClickRef = useRef(false);
  const blockClickTimerRef = useRef(0);
  const runGestureApiRef = useRef({});
  const widgetsRef = useRef(widgets);
  const selectedIdsRef = useRef(selectedIds);
  viewRef.current = { zoom, pan };
  widgetsRef.current = widgets;
  selectedIdsRef.current = selectedIds;
  settingsDraftRef.current = settingsDraft;
  hidePickSideRef.current = hidePickSide;
  onStatusRef.current = onStatus;
  onCountRef.current = onCount;
  useEffect(() => {
    setSettingsTab("tool");
    setImageAdjustOpen(false);
    setFontEditOpen(false);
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
  const showFrame = board.showFrame !== false;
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
  const liveConsole =
    running && widgets.some((item) => item.kind === "windowlog" && String(item.windowName || "").trim());
  const editingConsole = canEdit && settingsDraft?.kind === "windowlog";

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
    if (!editingConsole) return undefined;
    let alive = true;
    listMonitorConsoleLogs()
      .then((data) => {
        if (!alive) return;
        setConsoleWindows(Array.isArray(data?.windows) ? data.windows : []);
      })
      .catch(() => {
        if (alive) setConsoleWindows([]);
      });
    return () => {
      alive = false;
    };
  }, [editingConsole]);

  useEffect(() => {
    if (!liveConsole) return undefined;
    let alive = true;
    const stop = startPoll(async () => {
      const list = widgetsRef.current.filter(
        (item) => item.kind === "windowlog" && String(item.windowName || "").trim()
      );
      const names = [...new Set(list.map((item) => String(item.windowName).trim()))];
      const expanded = consoleExpandedRef.current;
      const full = names.filter((name) => list.some((item) => String(item.windowName).trim() === name && expanded[item.id]));
      try {
        const data = await listMonitorConsoleLogs({ windows: names, full });
        if (!alive) return;
        if (Array.isArray(data?.windows)) setConsoleWindows(data.windows);
        setConsoleLines(data?.logs && typeof data.logs === "object" ? data.logs : {});
      } catch {
        if (alive) setConsoleLines({});
      }
    }, 1000);
    return () => {
      alive = false;
      stop();
    };
  }, [liveConsole, consoleTick]);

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
      setCropping(false);
      setCropPreview(null);
      cropRef.current = null;
      setCropTargetId("");
      cropTargetRef.current = "";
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
    for (const timer of hiddenArmTimersRef.current.values()) clearTimeout(timer);
    hiddenArmTimersRef.current.clear();
    setHiddenArm((prev) => (Object.keys(prev).length ? {} : prev));
    return undefined;
  }, [running]);

  useEffect(() => {
    return () => {
      for (const timer of delayTimersRef.current.values()) clearTimeout(timer);
      delayTimersRef.current.clear();
      for (const timer of hiddenArmTimersRef.current.values()) clearTimeout(timer);
      hiddenArmTimersRef.current.clear();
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
    onChange(normalizeWidgetGroups(widgetsRef.current.filter((item) => !ids.has(item.id))));
    setSelectedIds([]);
    setSettingsId("");
    setContextMenu(null);
    return true;
  }

  function pasteClipboard() {
    const clip = clipboardRef.current;
    if (!clip.length) return false;
    const growing = [...widgetsRef.current];
    const groupMap = new Map();
    const pasted = clip.map((item) => {
      const oldGroup = String(item.groupId || "").trim();
      let groupId = "";
      if (oldGroup) {
        if (!groupMap.has(oldGroup)) groupMap.set(oldGroup, newId());
        groupId = groupMap.get(oldGroup);
      }
      const copy = {
        ...item,
        id: newId(),
        groupId,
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
    onChange(normalizeWidgetGroups(growing));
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
        const only = ids.length === 1 ? list.find((item) => item.id === ids[0]) : null;
        const moveIds = only ? savedGroupIds(list, only) : [];
        const moving = moveIds.length > 1 ? moveIds : ids;
        onChange(
          list.map((item) =>
            moving.includes(item.id)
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
      onChange(normalizeWidgetGroups(list.filter((item) => !idList.includes(item.id))));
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
    const nextPan = { x: mx - worldX * nextZoom, y: my - worldY * nextZoom };
    viewRef.current = { zoom: nextZoom, pan: nextPan };
    setPan(nextPan);
    setZoom(nextZoom);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    function onWheel(event) {
      if (event.target?.closest?.(".mon-window-log-list.is-scroll")) return;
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

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const down = (event) => runGestureApiRef.current.onDown?.(event);
    const move = (event) => runGestureApiRef.current.onMove?.(event);
    const up = (event) => runGestureApiRef.current.onUp?.(event);
    const click = (event) => runGestureApiRef.current.onClick?.(event);
    viewport.addEventListener("pointerdown", down, true);
    viewport.addEventListener("pointermove", move, { capture: true, passive: false });
    viewport.addEventListener("pointerup", up, true);
    viewport.addEventListener("pointercancel", up, true);
    viewport.addEventListener("click", click, true);
    return () => {
      viewport.removeEventListener("pointerdown", down, true);
      viewport.removeEventListener("pointermove", move, true);
      viewport.removeEventListener("pointerup", up, true);
      viewport.removeEventListener("pointercancel", up, true);
      viewport.removeEventListener("click", click, true);
    };
  }, []);

  function clientToElement(clientX, clientY, el) {
    const rect = el.getBoundingClientRect();
    const width = el.offsetWidth || rect.width || 1;
    const height = el.offsetHeight || rect.height || 1;
    return {
      x: ((clientX - rect.left) / (rect.width || 1)) * width,
      y: ((clientY - rect.top) / (rect.height || 1)) * height,
    };
  }

  function widgetViewBounds(widget) {
    const full = mapWorldBounds(mapPoints, amrs, running).full;
    return (
      viewBounds(full, {
        minX: cropNumber(widget?.cropMinX),
        maxX: cropNumber(widget?.cropMaxX),
        minY: cropNumber(widget?.cropMinY),
        maxY: cropNumber(widget?.cropMaxY),
      }) || full
    );
  }

  function beginCrop(event, widget) {
    const el = widget ? event.currentTarget : boardRef.current;
    if (!el || !liveBounds) return;
    const point = clientToElement(event.clientX, event.clientY, el);
    const targetId = widget?.id || cropTargetRef.current || "";
    cropRef.current = {
      targetId,
      el,
      x0: point.x,
      y0: point.y,
      width: widget ? widget.w : mapW,
      height: widget ? widget.h : mapH,
      pad: widget ? 16 : MAP_PAD,
      bounds: widget ? widgetViewBounds(widget) : liveBounds,
    };
    setCropPreview({ id: widget ? widget.id : "", x: point.x, y: point.y, w: 0, h: 0 });
    if (widget) setSelectedIds([widget.id]);
    viewportRef.current?.setPointerCapture?.(event.pointerId);
  }

  function clientToBoard(clientX, clientY) {
    const board = boardRef.current;
    const { zoom: currentZoom } = viewRef.current;
    if (!board) return clientToWorld(clientX, clientY);
    const rect = board.getBoundingClientRect();
    const scale = currentZoom || 1;
    return {
      x: (clientX - rect.left) / scale,
      y: (clientY - rect.top) / scale,
    };
  }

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

  function beginPanAt(event, startX, startY) {
    const { pan: currentPan } = viewRef.current;
    panRef.current = {
      active: true,
      startX,
      startY,
      originX: currentPan.x,
      originY: currentPan.y,
    };
    setPanning(true);
    viewportRef.current?.setPointerCapture?.(event.pointerId);
  }

  function beginPan(event) {
    beginPanAt(event, event.clientX, event.clientY);
  }

  function runTouchPoints() {
    return [...runPointersRef.current.values()].filter(
      (item) => item.pointerType === "touch" || item.pointerType === "pen"
    );
  }

  function pinchMetrics() {
    const pts = runTouchPoints();
    if (pts.length < 2) return null;
    const [a, b] = pts;
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
    };
  }

  function logListCanScroll(target) {
    const list = target?.closest?.(".mon-window-log-list.is-scroll");
    if (!list) return false;
    return list.scrollHeight > list.clientHeight + 1;
  }

  function onRunPointerDown(event) {
    if (!running || screenLocked) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.target?.closest?.(".canvas-controls")) return;
    const info = {
      x: event.clientX,
      y: event.clientY,
      sx: event.clientX,
      sy: event.clientY,
      pointerType: event.pointerType || "mouse",
      scroll: logListCanScroll(event.target),
      list: event.target?.closest?.(".mon-window-log-list.is-scroll") || null,
      control: Boolean(event.target?.closest?.("button, input, select, textarea, label")),
    };
    runPointersRef.current.set(event.pointerId, info);
    if (runTouchPoints().length >= 2) {
      event.preventDefault();
      slideRef.current = true;
      blockClickRef.current = true;
      panRef.current.active = false;
      setPanning(false);
      const metrics = pinchMetrics();
      pinchRef.current = metrics ? { dist: metrics.dist, zoom: viewRef.current.zoom } : null;
      return;
    }
    if (info.scroll || info.control) return;
    if (event.target?.closest?.("[data-widget-id]")) {
      event.preventDefault();
      beginPanAt(event, event.clientX, event.clientY);
    }
  }

  function onRunPointerMove(event) {
    const info = runPointersRef.current.get(event.pointerId);
    if (!info || !running || screenLocked) return;
    const dx = event.clientX - info.x;
    const dy = event.clientY - info.y;
    info.x = event.clientX;
    info.y = event.clientY;
    if (info.scroll && info.list && runTouchPoints().length < 2) {
      event.preventDefault();
      info.list.scrollLeft -= dx;
      info.list.scrollTop -= dy;
      return;
    }
    if (runTouchPoints().length >= 2 && pinchRef.current) {
      event.preventDefault();
      const metrics = pinchMetrics();
      if (!metrics || !pinchRef.current.dist) return;
      const next = clampZoom(pinchRef.current.zoom * (metrics.dist / pinchRef.current.dist));
      zoomAtPoint(next, metrics.cx, metrics.cy);
      pinchRef.current = { dist: metrics.dist, zoom: next };
      return;
    }
    if (panRef.current.active || info.scroll) {
      if (panRef.current.active && info.pointerType !== "mouse") event.preventDefault();
      return;
    }
    if (!info.control) return;
    if (Math.hypot(event.clientX - info.sx, event.clientY - info.sy) < RUN_PAN_SLOP) return;
    slideRef.current = true;
    blockClickRef.current = true;
    beginPanAt(event, info.sx, info.sy);
  }

  function onRunPointerUp(event) {
    runPointersRef.current.delete(event.pointerId);
    if (runTouchPoints().length < 2) pinchRef.current = null;
    if (!runPointersRef.current.size) {
      slideRef.current = false;
      if (blockClickRef.current) {
        window.clearTimeout(blockClickTimerRef.current);
        blockClickTimerRef.current = window.setTimeout(() => {
          blockClickRef.current = false;
        }, 500);
      }
      return;
    }
    const left = runPointersRef.current.values().next().value;
    if (left) {
      left.sx = left.x;
      left.sy = left.y;
    }
  }

  function onRunClick(event) {
    if (!blockClickRef.current) return;
    blockClickRef.current = false;
    window.clearTimeout(blockClickTimerRef.current);
    event.preventDefault();
    event.stopPropagation();
  }

  runGestureApiRef.current = {
    onDown: onRunPointerDown,
    onMove: onRunPointerMove,
    onUp: onRunPointerUp,
    onClick: onRunClick,
  };

  function onPointerDown(event) {
    const middle = event.button === 1;
    if (middle) {
      event.preventDefault();
      if (screenLocked) return;
      beginPan(event);
      return;
    }
    if (
      event.target.closest("[data-widget-id]") ||
      event.target.closest("button, input, select") ||
      event.target.closest("[data-resize-handle], [data-rotate-handle], [data-board-resize]")
    ) {
      return;
    }
    const left = event.button === 0;
    if (!left) return;
    event.preventDefault();
    if (screenLocked) return;
    if (canEdit && left && cropping) {
      beginCrop(event, null);
      return;
    }
    if (canEdit && left && drawTool) {
      const point = clientToWorld(event.clientX, event.clientY);
      drawRef.current = { kind: drawTool, x0: point.x, y0: point.y, points: [point] };
      setDrawPreview({ kind: drawTool, x0: point.x, y0: point.y, x1: point.x, y1: point.y, points: [point] });
      setSelectedIds([]);
      setSettingsId("");
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (canEdit && left && hidePickSideRef.current) {
      const point = clientToBoard(event.clientX, event.clientY);
      const side = hidePickSideRef.current;
      const draft = settingsDraftRef.current;
      const lists = hideIdLists(draft);
      const additive = event.shiftKey || event.ctrlKey || event.metaKey;
      hideMarqueeRef.current = {
        x0: point.x,
        y0: point.y,
        side,
        additive,
        baseIds: additive ? [...(side === "off" ? lists.off : lists.on)] : [],
        moved: false,
        hits: [],
      };
      setMarquee({ x: point.x, y: point.y, w: 0, h: 0 });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (canEdit && left && !event.altKey) {
      const point = clientToBoard(event.clientX, event.clientY);
      const additive = event.shiftKey || event.ctrlKey || event.metaKey;
      marqueeRef.current = {
        x0: point.x,
        y0: point.y,
        additive,
        baseIds: additive ? [...selectedIdsRef.current] : [],
        moved: false,
      };
      setMarquee({ x: point.x, y: point.y, w: 0, h: 0 });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    setSelectedIds([]);
    setSettingsId("");
    beginPan(event);
  }

  function onPointerMove(event) {
    if (screenLocked) return;
    if (cropRef.current) {
      const point = clientToElement(event.clientX, event.clientY, cropRef.current.el);
      setCropPreview({
        id: cropRef.current.id,
        x: Math.min(cropRef.current.x0, point.x),
        y: Math.min(cropRef.current.y0, point.y),
        w: Math.abs(point.x - cropRef.current.x0),
        h: Math.abs(point.y - cropRef.current.y0),
      });
      return;
    }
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
      onBoardChange?.(clampBoard({ ...board, w, h, custom: true }));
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
    if (hideMarqueeRef.current && canEdit) {
      const draft = hideMarqueeRef.current;
      const point = clientToBoard(event.clientX, event.clientY);
      if (!draft.moved && Math.hypot(point.x - draft.x0, point.y - draft.y0) < 4) return;
      draft.moved = true;
      const box = marqueeBox(draft.x0, draft.y0, point.x, point.y);
      setMarquee(box);
      const skip = String(settingsDraftRef.current?.id || "");
      const hits = widgetsRef.current
        .filter((item) => item.id !== skip && boxesIntersect(widgetBox(item), box))
        .map((item) => item.id);
      draft.hits = hits;
      const next = draft.additive ? [...new Set([...draft.baseIds, ...hits])] : hits;
      setHidePreviewIds(next);
      return;
    }
    if (marqueeRef.current && canEdit) {
      const draft = marqueeRef.current;
      const point = clientToBoard(event.clientX, event.clientY);
      if (!draft.moved && Math.hypot(point.x - draft.x0, point.y - draft.y0) < 4) return;
      draft.moved = true;
      const box = marqueeBox(draft.x0, draft.y0, point.x, point.y);
      setMarquee(box);
      const hidden = hiddenByButtons(widgetsRef.current, running);
      const hits = widgetsRef.current
        .filter((item) => !hidden.has(item.id) && boxesIntersect(widgetBox(item), box))
        .map((item) => item.id);
      const next = draft.additive ? [...new Set([...draft.baseIds, ...hits])] : hits;
      setSelectedIds(next);
      setSettingsId("");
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
    if (cropRef.current) {
      const draft = cropRef.current;
      const point = clientToElement(event.clientX, event.clientY, draft.el);
      cropRef.current = null;
      setCropPreview(null);
      const crop = cropFromPixels(
        draft.x0,
        draft.y0,
        point.x,
        point.y,
        draft.bounds,
        draft.width,
        draft.height,
        draft.pad
      );
      if (crop) {
        const targetId = draft.targetId || "";
        if (targetId) {
          onChange(widgetsRef.current.map((item) => (item.id === targetId ? { ...item, ...crop } : item)));
          setSettingsDraft((prev) => (prev && prev.id === targetId ? { ...prev, ...crop } : prev));
        } else {
          onBoardChange?.(clampBoard({ ...board, w: mapW, h: mapH, ...crop }));
        }
        cropTargetRef.current = "";
        setCropTargetId("");
        setCropping(false);
      }
    }
    if (drawRef.current) {
      finishDrawing(clientToWorld(event.clientX, event.clientY));
    }
    if (hideMarqueeRef.current) {
      const draft = hideMarqueeRef.current;
      if (draft.moved) {
        const next = draft.additive ? [...new Set([...draft.baseIds, ...draft.hits])] : draft.hits;
        setSettingsDraft((prev) => (prev ? { ...prev, ...hideListsPatch(prev, draft.side, next) } : prev));
      }
      hideMarqueeRef.current = null;
      setHidePreviewIds(null);
      setMarquee(null);
    }
    if (marqueeRef.current) {
      const draft = marqueeRef.current;
      if (!draft.moved && !draft.additive) {
        setSelectedIds([]);
        setSettingsId("");
      } else if (draft.moved && draft.additive) {
        const joined = absorbIntoSavedGroup(draft.baseIds, selectedIdsRef.current);
        if (joined) setSelectedIds(joined);
      }
      marqueeRef.current = null;
      setMarquee(null);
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

  function pickHiddenNode(widget, additive) {
    const side = hidePickSideRef.current;
    const draft = settingsDraftRef.current;
    if (!side || !draft || widget.id === draft.id) return;
    const lists = hideIdLists(draft);
    const current = side === "off" ? lists.off : lists.on;
    const next = additive
      ? current.includes(widget.id)
        ? current.filter((id) => id !== widget.id)
        : [...current, widget.id]
      : [widget.id];
    setSettingsDraft((prev) => (prev ? { ...prev, ...hideListsPatch(prev, side, next) } : prev));
  }

  function startWidgetDrag(event, widget) {
    if (!canEdit) return;
    if (event.button !== 0) return;
    if (hidePickSideRef.current) {
      event.stopPropagation();
      event.preventDefault();
      pickHiddenNode(widget, event.shiftKey || event.ctrlKey || event.metaKey);
      return;
    }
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
      const mates = savedGroupIds(widgets, widget);
      nextIds = mates.length > 1 ? mates : [widget.id];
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

  function absorbIntoSavedGroup(baseIds, nextIds) {
    if (!baseIds.length) return null;
    const list = widgetsRef.current;
    const base = list.filter((item) => baseIds.includes(item.id));
    const gids = [
      ...new Set(base.map((item) => String(item.groupId || "").trim()).filter(Boolean)),
    ];
    if (gids.length !== 1) return null;
    const gid = gids[0];
    if (list.filter((item) => String(item.groupId || "").trim() === gid).length < 2) return null;
    const idSet = new Set(nextIds);
    onChange(list.map((item) => (idSet.has(item.id) ? { ...item, groupId: gid } : item)));
    return [...idSet];
  }

  function groupSelected() {
    const ids = selectedIdsRef.current;
    if (ids.length < 2) return;
    const gid = newId();
    const idSet = new Set(ids);
    onChange(
      normalizeWidgetGroups(
        widgetsRef.current.map((item) => (idSet.has(item.id) ? { ...item, groupId: gid } : item))
      )
    );
    setContextMenu(null);
  }

  function ungroupSelected() {
    const ids = new Set(selectedIdsRef.current);
    const gids = new Set(
      widgetsRef.current
        .filter((item) => ids.has(item.id) && String(item.groupId || "").trim())
        .map((item) => String(item.groupId).trim())
    );
    if (!gids.size) return;
    onChange(
      widgetsRef.current.map((item) => (gids.has(String(item.groupId || "").trim()) ? { ...item, groupId: "" } : item))
    );
    setContextMenu(null);
  }

  function startGroupDrag(event, groupIds) {
    if (!canEdit || event.button !== 0 || hidePickSideRef.current) return;
    const ids = (groupIds || selectedIdsRef.current).filter(Boolean);
    if (ids.length < 2) return;
    event.stopPropagation();
    event.preventDefault();
    setSelectedIds(ids);
    const origins = {};
    for (const item of widgetsRef.current) {
      if (ids.includes(item.id)) origins[item.id] = { x: item.x, y: item.y };
    }
    dragRef.current = {
      ids: [...ids],
      origins,
      sx: event.clientX,
      sy: event.clientY,
      moved: true,
    };
    lastClickRef.current = { id: "", at: 0, moved: true };
    viewportRef.current?.setPointerCapture?.(event.pointerId);
  }

  function startResize(event, widget, handle) {
    if (!canEdit || hidePickSideRef.current) return;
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

  function addMapPanel() {
    if (!canEdit) return;
    const maps = widgets.filter((item) => item.kind === "map");
    const size = SIZES.map;
    const col = maps.length % 2;
    const row = Math.floor(maps.length / 2);
    const x = 16 + col * (size.w + 12);
    const y = 16 + row * (size.h + 12);
    const widget = {
      ...createWidget("map", x + size.w / 2, y + size.h / 2, widgets),
      x,
      y,
      name: t("mon.mapName", { n: maps.length + 1 }),
      text: t("mon.mapName", { n: maps.length + 1 }),
    };
    onChange([...widgets, widget]);
    setSelectedIds([widget.id]);
    setSettingsId("");
    setDrawTool("");
    setDrawPreview(null);
    drawRef.current = null;
    setCropPreview(null);
    cropRef.current = null;
    cropTargetRef.current = widget.id;
    setCropTargetId(widget.id);
    setCropping(true);
  }

  function setBoardSize(next) {
    if (!canEdit) return;
    onBoardChange?.(clampBoard({ ...board, ...next, custom: true }));
  }

  function fitBoardToMap() {
    if (!canEdit) return;
    onBoardChange?.(boardSizeForBounds(shownBounds || liveBounds, board));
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
    if (!canEdit || hidePickSideRef.current) return;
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

  const world = mapWorldBounds(mapPoints, amrs, running);
  const liveBounds = world.full;
  const shownBounds = viewBounds(liveBounds, {
    minX: cropNumber(board.cropMinX),
    maxX: cropNumber(board.cropMaxX),
    minY: cropNumber(board.cropMinY),
    maxY: cropNumber(board.cropMaxY),
  });
  const autoBoard = boardSizeForBounds(shownBounds || liveBounds, board);
  const mapW = board.custom ? board.w : autoBoard.w;
  const mapH = board.custom ? board.h : autoBoard.h;
  const frameBounds = cropping ? liveBounds : shownBounds || liveBounds;
  const lampMarks = amrLampMarks(widgets, running, ioStatus, windows, programs, amrs, conWindowRows);
  const boardScene = projectMap(mapPoints, amrs, running, frameBounds, mapW, mapH);
  const boardCropOutline =
    cropping && !cropTargetId && !(cropPreview && !cropPreview.id)
      ? cropScreenBox(board, liveBounds, mapW, mapH, MAP_PAD)
      : null;

  const settings = settingsDraft && settingsDraft.id === settingsId ? settingsDraft : null;
  const settingsTool = findMonitorTool(settings?.kind);
  const settingsLabel = settingsTool?.labelKey ? t(settingsTool.labelKey) : settingsTool?.label || "Setting";
  const hiddenButtons = (widgets || []).filter((item) => item.kind === "button" && item.mode === "hidden");
  const lampLock = idsLockedByWindowLamps(
    widgets,
    running,
    ioStatus,
    windows,
    programs,
    amrs,
    conWindowRows
  );
  const lampLockedIds = lampLock.locked;
  const lampOfflineIds = lampLock.offline;
  const hideMarked = new Set(
    hidePreviewIds ||
      (hidePickSide && settings
        ? hidePickSide === "off"
          ? hideIdLists(settings).off
          : hideIdLists(settings).on
        : [])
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
    setHidePickSide("");
    setHidePreviewIds(null);
    hideMarqueeRef.current = null;
    setSettingsId("");
    setSettingsDraft(null);
    setImageAdjustOpen(false);
    setFontEditOpen(false);
    setIconLibraryOpen(false);
    setWordlampLibraryIndex(-1);
    setIconFaceSide("");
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
    if (next.imageOn === url) next = { ...next, imageOn: "" };
    if (next.imageOff === url) next = { ...next, imageOff: "" };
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

  function clearHiddenArm(id) {
    const timer = hiddenArmTimersRef.current.get(id);
    if (timer) clearTimeout(timer);
    hiddenArmTimersRef.current.delete(id);
    setHiddenArm((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  async function setButtonOn(widget, on) {
    if (!running) return;
    if (lampLockedIds.has(widget.id)) return;
    if (widget.mode === "hidden") {
      if (hiddenArmTimersRef.current.has(widget.id)) return;
      const target = Boolean(on);
      setHiddenArm((prev) => ({ ...prev, [widget.id]: target }));
      const timer = setTimeout(() => {
        clearHiddenArm(widget.id);
        onStatusRef.current?.(widget.id, target);
      }, HIDDEN_ARM_MS);
      hiddenArmTimersRef.current.set(widget.id, timer);
      return;
    }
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

  const savedFrames = canEdit && !marquee ? widgetGroups(widgets) : [];
  const selectionIsSaved = savedFrames.some(
    (group) => group.ids.length === selectedIds.length && group.ids.every((id) => selectedIds.includes(id))
  );
  const groupBox = canEdit && selectedIds.length > 1 && !marquee && !selectionIsSaved ? selectionBounds(widgets, selectedIds) : null;
  const canUngroup = widgets.some((item) => selectedIds.includes(item.id) && savedGroupIds(widgets, item).length > 1);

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
                  onClick={() => {
                    setCropping(false);
                    setCropPreview(null);
                    cropRef.current = null;
                    setDrawTool((prev) => (prev === item.kind ? "" : item.kind));
                  }}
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
          (canEdit && drawTool ? " is-drawing" : "") +
          (canEdit && cropping ? " is-cropping" : "")
        }
        ref={viewportRef}
        onDragOver={(event) => event.preventDefault()}
        onDrop={applyDrop}
        onMouseDown={(event) => {
          if (event.button === 1) event.preventDefault();
        }}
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
              <button
                className="btn btn-ghost canvas-btn"
                type="button"
                disabled={selectedIds.length < 2}
                title={t("mon.group")}
                onClick={groupSelected}
              >
                {t("mon.group")}
              </button>
              <button
                className="btn btn-ghost canvas-btn"
                type="button"
                disabled={!canUngroup}
                title={t("mon.ungroup")}
                onClick={ungroupSelected}
              >
                {t("mon.ungroup")}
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
              <button
                className={"btn btn-ghost canvas-btn" + (showFrame ? " is-active" : "")}
                type="button"
                title={t("mon.showFrame")}
                onClick={() =>
                  onBoardChange?.(
                    clampBoard({
                      ...board,
                      w: mapW,
                      h: mapH,
                      custom: board.custom,
                      showFrame: !showFrame,
                    })
                  )
                }
              >
                {showFrame ? t("mon.hideFrame") : t("mon.showFrame")}
              </button>
              <button
                className={"btn btn-ghost canvas-btn" + (cropTargetId ? " is-active" : "")}
                type="button"
                title={t("mon.addMapDraw")}
                onClick={addMapPanel}
              >
                {t("mon.addMap")}
              </button>
              <button
                className={"btn btn-ghost canvas-btn" + (cropping && !cropTargetId ? " is-active" : "")}
                type="button"
                title={t("mon.cropDraw")}
                onClick={() => {
                  setDrawTool("");
                  setDrawPreview(null);
                  drawRef.current = null;
                  setCropPreview(null);
                  cropRef.current = null;
                  cropTargetRef.current = "";
                  setCropTargetId("");
                  setCropping((on) => !on);
                }}
              >
                {t("mon.crop")}
              </button>
              <button
                className="btn btn-ghost canvas-btn"
                type="button"
                onClick={() =>
                  onBoardChange?.(
                    clampBoard({
                      ...board,
                      w: mapW,
                      h: mapH,
                      cropMinX: "",
                      cropMaxX: "",
                      cropMinY: "",
                      cropMaxY: "",
                    })
                  )
                }
              >
                {t("mon.cropAll")}
              </button>
            </div>
          ) : null}
        </CanvasControls>
        <div className={running || amrError || mapError ? "canvas-status" : "canvas-hint"}>
          {running
            ? amrError
              ? `AMR: ${amrError}`
              : t("mon.runStats", { amrs: boardScene.amrs.length, points: mapPoints.length, parks: parks.length })
            : mapError
              ? t("mon.mapError", { error: mapError })
              : locked
                ? "Click Edit to arrange tools."
                : cropping
                  ? cropTargetId
                    ? t("mon.addMapDraw")
                    : t("mon.cropDraw")
                  : drawTool
                    ? t("mon.drawHint")
                    : t("mon.editHint")}
        </div>
        <div
          className="canvas-surface"
          style={{
            transform: `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px) scale(${zoom})`,
            transformOrigin: "0 0",
          }}
        >
          <div
            ref={boardRef}
            className={
              "mon-board" +
              (canEdit ? " is-resizable" : "") +
              (cropping ? " is-cropping" : "") +
              (showFrame ? "" : " is-frameless")
            }
            style={{ width: mapW, height: mapH }}
          >
            <MapScene
              scene={boardScene}
              width={mapW}
              height={mapH}
              showLabels={showPointLabels}
              pointWord={t("mon.point")}
              floatMarkers
              lampMarks={lampMarks}
            />
            <CropRect box={boardCropOutline} />
            {cropPreview && !cropPreview.id ? <CropRect box={cropPreview} active /> : null}
            {savedFrames.map((group) => (
              <div
                key={group.id}
                className={
                  "mon-select-group is-saved" +
                  (group.ids.some((id) => selectedIds.includes(id)) ? " is-active" : "")
                }
                style={{
                  left: group.box.x - 6,
                  top: group.box.y - 6,
                  width: group.box.w + 12,
                  height: group.box.h + 12,
                }}
                onPointerDown={(event) => startGroupDrag(event, group.ids)}
              />
            ))}
            {groupBox ? (
              <div
                className="mon-select-group"
                style={{
                  left: groupBox.x - 6,
                  top: groupBox.y - 6,
                  width: groupBox.w + 12,
                  height: groupBox.h + 12,
                }}
                onPointerDown={(event) => startGroupDrag(event)}
              />
            ) : null}
            {marquee ? (
              <div
                className={"mon-select-marquee" + (hidePickSide ? " is-hide" : "")}
                style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
              />
            ) : null}
            {widgets
              .filter((widget) => !hiddenByButtons(widgets, running).has(widget.id))
              .map((widget) => {
              const isRevealing = revealingNow(revealUntil, widget.id);
              const lampLocked = lampLockedIds.has(widget.id);
              const lampOffline = lampOfflineIds.has(widget.id);
              const lockThis = isRevealing || lampLocked;
              const lockTitle = isRevealing
                ? t("mon.lockWait")
                : lampOffline
                  ? t("mon.lockOffline")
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
                  (lockThis ? " is-lock-pop" : "") +
                  (cropping && widget.kind === "map" ? " is-crop-target" : "") +
                  (cropTargetId === widget.id ? " is-crop-focus" : "") +
                  (hideMarked.has(widget.id) ? " is-hide-target" : "") +
                  (fontLook(widget).className ? " " + fontLook(widget).className : "")
                }
                style={{
                  ...widgetFrameStyle(liveStartStopFrame(widget, running, windows), theme),
                  ...fontLook(widget).style,
                  ...(isRevealing ? { "--mon-reveal-ms": `${HIDDEN_REVEAL_MS}ms` } : {}),
                  ...(cropping && widget.kind !== "map" ? { pointerEvents: "none" } : {}),
                }}
                title={isRevealing ? t("mon.lockWait") : undefined}
                onPointerDown={(event) => {
                  if (event.button === 1) {
                    event.preventDefault();
                    return;
                  }
                  if (isRevealing) {
                    event.preventDefault();
                    event.stopPropagation();
                    return;
                  }
                  if (cropping && widget.kind === "map" && event.button === 0) {
                    event.preventDefault();
                    event.stopPropagation();
                    beginCrop(event, widget);
                    return;
                  }
                  startWidgetDrag(event, widget);
                }}
                onContextMenu={(event) => openWidgetMenu(event, widget)}
                onDoubleClick={() => {
                  if (hidePickSideRef.current) return;
                  if (canEdit) openSettings(widget.id);
                }}
              >
                {canEdit && String(widget.name || "").trim() ? (
                  <span className="mon-node-tag">{widget.name}</span>
                ) : null}
                <div className={"mon-widget-reveal" + (isRevealing ? " is-playing" : "")}>
                <WidgetBody
                  widget={widget}
                  running={running}
                  now={now}
                  ioStatus={ioStatus}
                  windows={windows}
                  programs={programs}
                  conWindowRows={conWindowRows}
                  consoleLines={consoleLines}
                  consoleExpanded={Boolean(consoleExpanded[widget.id])}
                  onToggleConsole={(id) => {
                    setConsoleExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
                    setConsoleTick((tick) => tick + 1);
                  }}
                  commandBusy={commandBusyId}
                  amrs={amrs}
                  buttonsLocked={lockThis}
                  hiddenArming={Object.prototype.hasOwnProperty.call(hiddenArm, widget.id)}
                  lockTitle={lockTitle}
                  lockPop={lockPop}
                  slideRef={slideRef}
                  mapPoints={mapPoints}
                  cropping={cropping}
                  cropPreview={cropPreview}
                  lampMarks={lampMarks}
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
                {canEdit && !hidePickSide && selectedIds.includes(widget.id) && selectedIds.length === 1 ? (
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
        <div className={"confirm-overlay" + (hidePickSide ? " is-canvas-pick" : "")} onDoubleClick={closeSettings}>
          <div
            className="mon-settings-row"
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
          <div className="confirm-dialog mon-settings-dialog">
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
              <>
              <section className="mon-settings-block">
                <h4 className="mon-settings-block-title">{t("mon.settingsIdentity")}</h4>
                <NodeIdentityFields
                  settings={settings}
                  onChange={patchSettings}
                  t={t}
                  multiline={settings.kind === "note"}
                />
                <div className="mon-font-edit-row">
                  <button
                    className={"btn btn-ghost mon-image-edit-btn" + (fontEditOpen ? " is-on" : "")}
                    type="button"
                    onClick={() => {
                      setImageAdjustOpen(false);
                      setFontEditOpen((open) => !open);
                    }}
                  >
                    {t("common.edit")}
                  </button>
                </div>
              </section>
              {toolHasDetail(settings.kind) ? (
              <section className="mon-settings-block">
                <h4 className="mon-settings-block-title">{t("mon.settingsDetail")}</h4>
              {settings.kind === "lamp" || settings.kind === "numeric" ? (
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
                            hiddenButtonId: "",
                            on: false,
                          });
                          return;
                        }
                        if (source === "program") {
                          const programName =
                            String(settings.programName || "").trim() ||
                            String(settings.name || "").trim() ||
                            nextProgramName(widgets, settings.id);
                          patchSettings({
                            mode: "program",
                            asProgram: true,
                            ip: "",
                            ioCode: "",
                            ioName: "",
                            windowName: "",
                            positionName: "",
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
                                windowName: "",
                                on: lampOnFromAmrStatus({ amrId }, conWindowRows),
                              })
                            }
                          />
                        </label>
                      ) : (
                        <label className="mon-prop">
                          <span>Window</span>
                          <FilterSelect
                            value={settings.windowName || ""}
                            placeholder={windows.length ? t("mon.pickWindow") : t("mon.noWindow")}
                            emptyLabel={windows.length ? t("mon.pickWindow") : t("mon.noWindow")}
                            allowEmpty
                            options={(settings.windowName && !windows.some((row) => row.window_name === settings.windowName)
                              ? [{ window_name: settings.windowName, status: "" }, ...windows]
                              : windows
                            ).map((row) => ({
                              value: row.window_name,
                              label: `${row.window_name}${row.status ? ` · status ${row.status}` : ""}`,
                            }))}
                            onChange={(windowName) => {
                              const row = windows.find((item) => item.window_name === windowName);
                              patchSettings({
                                mode: "window",
                                windowName,
                                on: String(row?.status) === "3",
                              });
                            }}
                          />
                        </label>
                      )}
                      
                      {settings.kind === "lamp" ? (
                        <label className="mon-prop">
                          <span>Hidden button</span>
                          <FilterSelect
                            value={settings.hiddenButtonId || ""}
                            placeholder={hiddenButtons.length ? t("mon.noHiddenBind") : t("mon.noHiddenButton")}
                            emptyLabel={hiddenButtons.length ? t("mon.noHiddenBind") : t("mon.noHiddenButton")}
                            allowEmpty
                            options={[
                              ...hiddenButtons.map((btn) => ({
                                value: btn.id,
                                label: btn.name || btn.text || btn.id,
                              })),
                              ...(settings.hiddenButtonId &&
                              !hiddenButtons.some((btn) => btn.id === settings.hiddenButtonId)
                                ? [{ value: settings.hiddenButtonId, label: settings.hiddenButtonId }]
                                : []),
                            ]}
                            onChange={(hiddenButtonId) => patchSettings({ hiddenButtonId })}
                          />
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
                        <FilterSelect
                          value={settings.positionName || ""}
                          placeholder={t("mon.pickPosition")}
                          emptyLabel={t("mon.pickPosition")}
                          allowEmpty
                          options={[
                            ...new Set(
                              [
                                ...(Array.isArray(parks) ? parks : []).map((p) => String(p.code || "").trim()),
                                ...(Array.isArray(mapPoints) ? mapPoints : []).map((p) => String(p.code || "").trim()),
                                ...(Array.isArray(amrs) ? amrs : []).map((a) => String(a.positionName || "").trim()),
                                String(settings.positionName || "").trim(),
                              ].filter(Boolean)
                            ),
                          ].map((code) => ({ value: code, label: code }))}
                          onChange={(positionName) => {
                            patchSettings({
                              mode: "position",
                              positionName,
                              on: false,
                            });
                          }}
                        />
                      </label>
                      
                    </>
                  ) : (
                    <>
                  <label className="mon-prop">
                    <span>IP</span>
                    <FilterSelect
                      value={settings.ip || ""}
                      placeholder={uniqueIps(ioStatus).length ? t("mon.pickIp") : t("mon.noIoData")}
                      emptyLabel={uniqueIps(ioStatus).length ? t("mon.pickIp") : t("mon.noIoData")}
                      allowEmpty
                      options={(settings.ip && !uniqueIps(ioStatus).includes(settings.ip)
                        ? [settings.ip, ...uniqueIps(ioStatus)]
                        : uniqueIps(ioStatus)
                      ).map((ip) => ({ value: ip, label: ip }))}
                      onChange={(ip) => {
                        const still = iosForIp(ioStatus, ip).find((row) => row.ioCode === settings.ioCode);
                        patchSettings({
                          ip,
                          ioCode: still ? still.ioCode : "",
                          ioName: still ? still.name : "",
                          on: false,
                        });
                      }}
                    />
                  </label>
                  <label className="mon-prop">
                    <span>Input/Output</span>
                    <FilterSelect
                      value={settings.ioCode || ""}
                      disabled={!settings.ip}
                      placeholder={
                        settings.ip
                          ? iosForIp(ioStatus, settings.ip).length
                            ? t("mon.pickIo")
                            : t("mon.ipNoIo")
                          : t("mon.pickIpFirst")
                      }
                      emptyLabel={
                        settings.ip
                          ? iosForIp(ioStatus, settings.ip).length
                            ? t("mon.pickIo")
                            : t("mon.ipNoIo")
                          : t("mon.pickIpFirst")
                      }
                      allowEmpty
                      options={(settings.ioCode &&
                      !iosForIp(ioStatus, settings.ip).some((row) => row.ioCode === settings.ioCode)
                        ? [
                            { ioCode: settings.ioCode, name: settings.ioName || settings.ioCode },
                            ...iosForIp(ioStatus, settings.ip),
                          ]
                        : iosForIp(ioStatus, settings.ip)
                      ).map((row) => ({ value: row.ioCode, label: ioOptionLabel(row) }))}
                      onChange={(ioCode) => {
                        const row = iosForIp(ioStatus, settings.ip).find((item) => item.ioCode === ioCode);
                        patchSettings({
                          ioCode: row?.ioCode || ioCode,
                          ioName: row?.name || "",
                          on: Number(row?.status) === 1,
                        });
                      }}
                    />
                  </label>
                  
                    </>
                  )}
                  {settings.kind === "numeric" ? (
                    <>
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
                  <ButtonFaceTabs
                    key={`${settings.id}-face`}
                    settings={settings}
                    onChange={patchSettings}
                    onOpenLibrary={(side) => {
                      setIconFaceSide(side === "on" ? "on" : "off");
                      setWordlampLibraryIndex(-1);
                      setIconLibraryOpen(true);
                    }}
                    t={t}
                  />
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
                      onChange={(event) => {
                        if (event.target.value !== "hidden") setHidePickSide("");
                        patchSettings({
                          mode: event.target.value,
                          on: false,
                          hideIds: event.target.value === "hidden" ? [...new Set([...hideIdLists(settings).on, ...hideIdLists(settings).off])] : [],
                          hideIdsOn: event.target.value === "hidden" ? hideIdLists(settings).on : [],
                          hideIdsOff: event.target.value === "hidden" ? hideIdLists(settings).off : [],
                          setWordId: event.target.value === "set" ? settings.setWordId || "" : "",
                          setValue: event.target.value === "set" ? settings.setValue || "" : "",
                        });
                      }}
                    >
                      <option value="momentary">Delay</option>
                      <option value="latch">ON / OFF</option>
                      <option value="hidden">Hidden</option>
                      <option value="set">Set</option>
                    </select>
                  </label>
                  {settings.mode === "hidden" ? (
                    <HideNodePicker
                      key={`${settings.id}-hide`}
                      widgets={widgets}
                      settings={settings}
                      t={t}
                      picking={Boolean(hidePickSide)}
                      onTogglePick={(side) => {
                        setHidePickSide((current) => {
                          if (current === side) return "";
                          setDrawTool("");
                          setDrawPreview(null);
                          drawRef.current = null;
                          return side;
                        });
                      }}
                      onPickSide={(side) => setHidePickSide(side)}
                      onChange={patchSettings}
                    />
                  ) : settings.mode === "set" ? (
                    <>
                      <label className="mon-prop">
                        <span>Word lamp</span>
                        <FilterSelect
                          value={settings.setWordId || ""}
                          placeholder={
                            widgets.some((item) => item.kind === "wordlamp")
                              ? t("block.wordlampPick")
                              : t("block.wordlampEmpty")
                          }
                          emptyLabel={
                            widgets.some((item) => item.kind === "wordlamp")
                              ? t("block.wordlampPick")
                              : t("block.wordlampEmpty")
                          }
                          allowEmpty
                          options={widgets
                            .filter((item) => item.kind === "wordlamp")
                            .map((item) => ({
                              value: item.id,
                              label: item.name || item.text || item.id.slice(0, 8),
                            }))}
                          onChange={(setWordId) => patchSettings({ setWordId })}
                        />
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
                </>
              ) : settings.kind === "map" ? (
                <>
                  <p className="mon-settings-empty">{t("mon.cropHint")}</p>
                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={() => {
                      setDrawTool("");
                      setCropPreview(null);
                      cropRef.current = null;
                      cropTargetRef.current = settings.id;
                      setCropTargetId(settings.id);
                      setSelectedIds([settings.id]);
                      setCropping(true);
                      closeSettings();
                    }}
                  >
                    {t("mon.crop")}
                  </button>
                  <label className="mon-prop mon-prop-check">
                    <span>{t("mon.showLabels")}</span>
                    <input
                      type="checkbox"
                      checked={settings.showPointLabels !== false}
                      onChange={(event) => patchSettings({ showPointLabels: event.target.checked })}
                    />
                  </label>
                  <label className="mon-prop mon-prop-check">
                    <span>{t("mon.showFrame")}</span>
                    <input
                      type="checkbox"
                      checked={settings.showFrame !== false}
                      onChange={(event) => patchSettings({ showFrame: event.target.checked })}
                    />
                  </label>
                  <label className="mon-prop mon-prop-check">
                    <span>{t("mon.showMapName")}</span>
                    <input
                      type="checkbox"
                      checked={settings.showMapName !== false}
                      onChange={(event) => patchSettings({ showMapName: event.target.checked })}
                    />
                  </label>
                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={() => {
                      const cleared = { cropMinX: "", cropMaxX: "", cropMinY: "", cropMaxY: "" };
                      onChange(widgets.map((item) => (item.id === settings.id ? { ...item, ...cleared } : item)));
                      patchSettings(cleared);
                    }}
                  >
                    {t("mon.cropAll")}
                  </button>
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
                      <span className="mon-image-frame is-preview">
                        <FilteredImage widget={settings} scope="preview" className="mon-image is-preview" />
                      </span>
                      <div className="mon-image-preview-actions">
                        <button
                          className="btn btn-ghost"
                          type="button"
                          onClick={() => patchSettings({ imageSrc: "" })}
                        >
                          {t("common.cancel")}
                        </button>
                        <button
                          className={"btn btn-ghost mon-image-edit-btn" + (imageAdjustOpen ? " is-on" : "")}
                          type="button"
                          onClick={() => {
                            setFontEditOpen(false);
                            setImageAdjustOpen((open) => !open);
                          }}
                        >
                          {t("common.edit")}
                        </button>
                      </div>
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
              ) : settings.kind === "windowlog" ? (
                <>
                  <label className="mon-prop">
                    <span>Window</span>
                    <FilterSelect
                      value={settings.windowName || ""}
                      placeholder={consoleWindows.length ? t("mon.pickWindow") : t("mon.noWindow")}
                      emptyLabel={consoleWindows.length ? t("mon.pickWindow") : t("mon.noWindow")}
                      allowEmpty
                      options={(settings.windowName && !consoleWindows.includes(settings.windowName)
                        ? [settings.windowName, ...consoleWindows]
                        : consoleWindows
                      ).map((name) => ({ value: name, label: name }))}
                      onChange={(windowName) => patchSettings({ windowName })}
                    />
                  </label>
                  <p className="mon-settings-empty">{t("mon.consoleHint")}</p>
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
              ) : null}
              </section>
              ) : null}
              </>
              ) : (
              <div className="mon-shape-editor">
                <div className="mon-shape-head">
                    <span
                    className={"mon-shape-swatch is-" + (settings.shape || defaultShape(settings.kind))}
                    style={{
                      background: paintColor(settings.fillColor, toColorInput(defaultFillColor(settings.kind), "#12353a")),
                      borderColor: paintColor(settings.borderColor, toColorInput(defaultBorderColor(settings.kind), "#5eead4")),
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
                    <SizeField
                      key={`${settings.id}-w`}
                      label={t("mon.width")}
                      value={settings.w}
                      min={minSize(settings.kind).w}
                      onCommit={(w) => patchSettings({ w })}
                    />
                    <SizeField
                      key={`${settings.id}-h`}
                      label={t("mon.height")}
                      value={settings.h}
                      min={minSize(settings.kind).h}
                      onCommit={(h) => patchSettings({ h })}
                    />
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
                          value={pickerHex(settings.fillColor, defaultFillColor(settings.kind))}
                          onChange={(event) =>
                            patchSettings({
                              fillColor: colorWithAlpha(
                                event.target.value,
                                isNoneColor(settings.fillColor) ? 1 : colorAlphaPercent(settings.fillColor) / 100,
                                event.target.value
                              ),
                            })
                          }
                        />
                        <input
                          value={shownColor(settings.fillColor, defaultFillColor(settings.kind))}
                          onChange={(event) => patchSettings({ fillColor: commitColorText(event.target.value) })}
                          placeholder="none"
                        />
                      </div>
                      <button
                        className={"btn btn-ghost mon-color-none" + (isNoneColor(settings.fillColor) ? " is-on" : "")}
                        type="button"
                        onClick={() => patchSettings({ fillColor: "transparent" })}
                      >
                        {t("mon.colorNone")}
                      </button>
                    </label>
                    <label className="mon-prop">
                      <span>{t("mon.border")}</span>
                      <div className="mon-color-row">
                        <input
                          type="color"
                          value={pickerHex(settings.borderColor, defaultBorderColor(settings.kind))}
                          onChange={(event) => patchSettings({ borderColor: event.target.value })}
                        />
                        <input
                          value={shownColor(settings.borderColor, defaultBorderColor(settings.kind))}
                          onChange={(event) => patchSettings({ borderColor: commitColorText(event.target.value) })}
                          placeholder="none"
                        />
                      </div>
                      <button
                        className={"btn btn-ghost mon-color-none" + (isNoneColor(settings.borderColor) ? " is-on" : "")}
                        type="button"
                        onClick={() => patchSettings({ borderColor: "transparent" })}
                      >
                        {t("mon.colorNone")}
                      </button>
                    </label>
                  </div>
                  <label className="mon-prop">
                    <span>{t("mon.fillBright", { n: colorAlphaPercent(settings.fillColor) })}</span>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={colorAlphaPercent(settings.fillColor)}
                      onChange={(event) =>
                        patchSettings({
                          fillColor: colorWithAlpha(
                            settings.fillColor,
                            Number(event.target.value) / 100,
                            defaultFillColor(settings.kind)
                          ),
                        })
                      }
                    />
                  </label>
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
                  setIconFaceSide("");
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
                        setIconFaceSide("");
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
                            : settings.kind === "button" && iconFaceSide === "on"
                              ? settings.imageOn || settings.imageSrc
                              : settings.kind === "button" && iconFaceSide === "off"
                                ? settings.imageOff || settings.imageSrc
                                : settings.imageSrc;
                        const selected = currentSrc === item.url;
                        const pickImage = () => {
                          if (settings.kind === "wordlamp" && wordlampLibraryIndex >= 0) {
                            patchPictureRow(wordlampLibraryIndex, { imageSrc: item.url });
                          } else if (settings.kind === "image") {
                            patchSettings({ imageSrc: item.url });
                          } else if (settings.kind === "button" && (iconFaceSide === "on" || iconFaceSide === "off")) {
                            patchSettings({ [iconFaceSide === "on" ? "imageOn" : "imageOff"]: item.url });
                          } else {
                            patchSettings({ imageSrc: item.url, imageName: label });
                          }
                          setIconLibraryOpen(false);
                          setWordlampLibraryIndex(-1);
                          setIconFaceSide("");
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
          {imageAdjustOpen && settings.kind === "image" ? (
            <aside className="mon-image-edit-pop" role="dialog" aria-label={t("common.edit")}>
              <div className="mon-icon-library-head">
                <span>{t("common.edit")}</span>
                <button className="btn btn-ghost" type="button" onClick={() => setImageAdjustOpen(false)}>
                  {t("common.close")}
                </button>
              </div>
              <ImageAdjustFields settings={settings} onChange={patchSettings} t={t} />
            </aside>
          ) : fontEditOpen ? (
            <aside className="mon-image-edit-pop" role="dialog" aria-label={t("mon.fontEdit")}>
              <div className="mon-icon-library-head">
                <span>{t("mon.fontEdit")}</span>
                <button className="btn btn-ghost" type="button" onClick={() => setFontEditOpen(false)}>
                  {t("common.close")}
                </button>
              </div>
              <FontEditFields settings={settings} onChange={patchSettings} t={t} />
            </aside>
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
          <button type="button" disabled={selectedList().length < 2} onClick={groupSelected}>
            {t("mon.group")}
          </button>
          <button type="button" disabled={!canUngroup} onClick={ungroupSelected}>
            {t("mon.ungroup")}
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
