import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { emptyIoState, isIoChosen, serializeIoBlock } from "@aitech/shared";
import { countBlocks } from "@/components/tasks/blockModel.js";
import { IotPager } from "@/components/IotPager.jsx";
import { usePrefs } from "@/hooks/usePrefs.js";
import { CanvasControls } from "@/components/CanvasControls.jsx";
import { newId } from "@/utils/id.js";
import { clampPage, pageCountForLength } from "@/utils/pager.js";
import { IoBlock } from "@/components/tasks/blocks.jsx";
import { FilterSelect } from "@/components/FilterSelect.jsx";

const AUTO_LOCKED_PAGE_SIZE = 10;
const DEFAULT_SURFACE_COUNT = 20;
const DEFAULT_SURFACE_ROWS = 5;
const MIN_SURFACE_COUNT = 1;
const MAX_SURFACE_COUNT = 200;
const MIN_SURFACE_ROWS = 1;
const MAX_SURFACE_ROWS = 40;

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;

function clampZoom(value) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

function isFormControl(target) {
  return Boolean(target?.closest?.("input, select, textarea, button, label, .io-chip"));
}

function isTriggerNode(node) {
  return node?.kind === "trigger";
}

function isBatteryNode(node) {
  return node?.kind === "battery";
}

function isConditionNode(node) {
  return isTriggerNode(node) || isBatteryNode(node);
}

function batteryStatus(node) {
  return node?.status === false ? false : true;
}

function triggerSummary(node) {
  if (node?.triggerType === "io") return "Trigger · IO";
  if (node?.triggerType === "button") {
    const name = String(node.button?.name || "").trim();
    return name ? `Trigger · ${name}` : "Trigger · Button";
  }
  return "Trigger";
}

function batterySummary(node) {
  return `Battery · ${batteryStatus(node)}`;
}

function conditionKind(group) {
  const node = (group?.nodes || []).find(isConditionNode);
  if (isBatteryNode(node)) return "battery";
  if (node?.triggerType === "io") return "io";
  if (node?.triggerType === "button") return "button";
  return "";
}

function taskNamesInGroup(group, taskMap, missingLabel) {
  const names = [];
  for (const node of group?.nodes || []) {
    if (node?.kind !== "task") continue;
    names.push(taskMap.get(node.taskId)?.name || missingLabel);
  }
  return names;
}

function windowHaystack(group, taskMap) {
  const bits = [`window${group.windowNo}`, String(group.windowNo || "")];
  for (const node of group.nodes || []) {
    if (isTriggerNode(node)) {
      bits.push("trigger", node.triggerType || "", node.button?.name || "", node.io?.deviceName || "", node.io?.deviceId || "");
    } else if (isBatteryNode(node)) {
      bits.push("battery", batteryStatus(node) ? "true" : "false");
    } else {
      bits.push(taskMap.get(node.taskId)?.name || "");
    }
  }
  return bits.join(" ").toLowerCase();
}

function isIoTriggerReady(io = {}) {
  const deviceId = String(io.deviceId || "").trim();
  if (!deviceId) return false;
  const inputs = io.inputs || {};
  return Object.values(inputs).some(isIoChosen);
}

function isTriggerNodeReady(node) {
  if (!isTriggerNode(node)) return false;
  if (node.triggerType === "io") return isIoTriggerReady(node.io || {});
  if (node.triggerType === "button") return Boolean(String(node.button?.item_id || "").trim());
  return false;
}

/** Window is ready when condition (Trigger/Battery) + ≥1 valid task card are wired correctly. */
function isAutoWindowReady(group, taskMap) {
  if (!group || !Array.isArray(group.nodes) || !group.nodes.length) return false;
  const nodes = group.nodes;
  const first = nodes[0];
  if (!isConditionNode(first)) return false;
  if (nodes.slice(1).some((node) => node.kind !== "task")) return false;

  const taskNodes = nodes.filter((node) => node.kind === "task");
  if (!taskNodes.length) return false;
  if (!taskNodes.every((node) => taskMap.get(node.taskId))) return false;

  if (isTriggerNode(first)) return isTriggerNodeReady(first);
  if (isBatteryNode(first)) return true;
  return false;
}

function createTriggerNode() {
  return {
    id: newId(),
    kind: "trigger",
    triggerType: "",
    io: { ...emptyIoState(), side: "inputs", outputs: {} },
    button: { item_id: "", name: "" },
  };
}

function createBatteryNode() {
  return {
    id: newId(),
    kind: "battery",
    status: true,
  };
}

function createGroup(nodes, windowNo) {
  return { id: newId(), nodes, windowNo };
}

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sortGroups(list) {
  return [...list].sort((a, b) => (Number(a.windowNo) || 0) - (Number(b.windowNo) || 0));
}

function assignWindowNos(list) {
  const used = new Set();
  return sortGroups(
    (list || []).map((group, index) => {
      let windowNo = Number(group.windowNo);
      if (!Number.isFinite(windowNo) || windowNo < 1 || used.has(windowNo)) {
        windowNo = index + 1;
        while (used.has(windowNo)) windowNo += 1;
      }
      used.add(windowNo);
      return { ...group, windowNo };
    })
  );
}

function resequenceSurfaces(list) {
  const next = (list || []).map((item) => ({ ...item }));
  let cursor = 1;
  for (const surface of next) {
    if (!surface.start || surface.start < cursor) surface.start = cursor;
    cursor = surface.start + surface.count;
  }
  return next;
}

function shiftGroupsWithSurfaces(prevSurfaces, nextSurfaces, groups) {
  const nextById = new Map((nextSurfaces || []).map((item) => [item.id, item]));
  const moves = (prevSurfaces || [])
    .map((prev) => {
      const next = nextById.get(prev.id);
      if (!next) return null;
      const oldStart = Number(prev.start) || 1;
      const count = Number(prev.count) || 0;
      const delta = (Number(next.start) || 1) - oldStart;
      if (!delta) return null;
      return { oldStart, oldEnd: oldStart + count - 1, delta };
    })
    .filter(Boolean);
  if (!moves.length) return groups;
  return (groups || []).map((group) => {
    const windowNo = Number(group.windowNo) || 0;
    const move = moves.find((item) => windowNo >= item.oldStart && windowNo <= item.oldEnd);
    if (!move) return group;
    return { ...group, windowNo: windowNo + move.delta };
  });
}

function coverSurfaces(list, groups) {
  const surfaces = resequenceSurfaces(list);
  const maxWindow = (groups || []).reduce((max, group) => Math.max(max, Number(group.windowNo) || 0), 0);
  if (!surfaces.length) {
    const total = Math.max(DEFAULT_SURFACE_COUNT, maxWindow || DEFAULT_SURFACE_COUNT);
    const created = [];
    let start = 1;
    let index = 1;
    while (start <= total) {
      created.push({
        id: `canvas-${index}`,
        name: `Canvas ${index}`,
        start,
        count: DEFAULT_SURFACE_COUNT,
        rows: DEFAULT_SURFACE_ROWS,
      });
      start += DEFAULT_SURFACE_COUNT;
      index += 1;
    }
    return created;
  }
  const last = surfaces[surfaces.length - 1];
  const lastEnd = last.start + last.count - 1;
  if (maxWindow > lastEnd) last.count += maxWindow - lastEnd;
  return surfaces;
}

function normalizeSurfaces(list, groups) {
  const raw = Array.isArray(list) ? list : [];
  const surfaces = raw.map((item, index) => ({
    id: String(item?.id || newId()),
    name: String(item?.name || `Canvas ${index + 1}`).trim() || `Canvas ${index + 1}`,
    start: clampInt(item?.start, 1, 9999, 0),
    count: clampInt(item?.count, MIN_SURFACE_COUNT, MAX_SURFACE_COUNT, DEFAULT_SURFACE_COUNT),
    rows: clampInt(item?.rows, MIN_SURFACE_ROWS, MAX_SURFACE_ROWS, DEFAULT_SURFACE_ROWS),
  }));
  return coverSurfaces(surfaces, groups);
}

function cloneGroups(groups) {
  return groups.map((group) => ({ ...group, nodes: [...group.nodes] }));
}

function takeNode(groups, id) {
  let node = null;
  const next = [];
  for (const group of groups) {
    const index = group.nodes.findIndex((item) => item.id === id);
    if (index < 0) {
      next.push(group);
      continue;
    }
    node = group.nodes[index];
    const nodes = group.nodes.filter((item) => item.id !== id);
    if (nodes.length) next.push({ ...group, nodes });
  }
  return { groups: next, node };
}

function insertIntoGroup(group, node, beforeId) {
  const nodes = [...group.nodes];
  if (!beforeId) {
    nodes.push(node);
    return { ...group, nodes };
  }
  const index = nodes.findIndex((item) => item.id === beforeId);
  if (index < 0) nodes.push(node);
  else nodes.splice(index, 0, node);
  return { ...group, nodes };
}

function canPlace(group, node, beforeId) {
  const beforeIndex = beforeId ? group.nodes.findIndex((item) => item.id === beforeId) : group.nodes.length;
  const insertAt = beforeIndex < 0 ? group.nodes.length : beforeIndex;
  const hasCondition = group.nodes.some(isConditionNode);

  if (isConditionNode(node)) {
    return !hasCondition && insertAt === 0;
  }
  return !(hasCondition && insertAt === 0);
}

function DropZone({
  groupId = "",
  beforeId = "",
  newGroup = false,
  windowNo = 0,
  accept = "both",
  dragKind = "",
  active,
  variant = "insert",
  label,
  className = "",
  edge = false,
}) {
  const closed = Boolean(dragKind) && accept !== "both" && accept !== dragKind;
  const key = `${newGroup ? "new" : "g"}:${windowNo || groupId}:${beforeId || "end"}`;
  return (
    <div
      className={
        "drop-zone" +
        (active ? " active" : "") +
        (closed ? " is-closed" : "") +
        (edge ? " is-edge" : "") +
        (variant === "insert" ? " drop-slot" : " drop-empty") +
        (className ? ` ${className}` : "")
      }
      data-drop-key={key}
      data-drop-group={groupId}
      data-drop-before={beforeId || ""}
      data-drop-new-group={newGroup ? "1" : ""}
      data-drop-window={windowNo || ""}
      data-drop-accept={accept}
    >
      {variant === "insert" ? (
        <span className="score-line" aria-hidden="true">
          <span className="score-pip" />
        </span>
      ) : (
        label
      )}
    </div>
  );
}

function serializePreviewNode(node, taskMap, index, t) {
  if (isTriggerNode(node)) {
    const entry = {
      seq: index + 1,
      kind: "trigger",
      triggerType: node.triggerType || "",
    };
    if (node.triggerType === "io") {
      entry.io = serializeIoBlock({ payload: node.io || emptyIoState() });
    }
    if (node.triggerType === "button") {
      entry.button = {
        item_id: node.button?.item_id || "",
        name: node.button?.name || "",
      };
    }
    return entry;
  }
  if (isBatteryNode(node)) {
    return {
      seq: index + 1,
      kind: "battery",
      status: batteryStatus(node),
    };
  }
  const task = taskMap.get(node.taskId);
  return {
    seq: index + 1,
    kind: "task",
    taskId: node.taskId,
    name: task?.name || t("auto.taskGone"),
    blocks: countBlocks(task?.blocks),
  };
}

function TriggerCanvasCard({ node, buttons = [], onPatch, onMoveDrag, locked = false }) {
  const { t } = usePrefs();
  const triggerType = node.triggerType || "";
  const selectedId = String(node.button?.item_id || "");
  const options = Array.isArray(buttons) ? [...buttons] : [];
  if (selectedId && !options.some((item) => item.item_id === selectedId)) {
    options.unshift({
      item_id: selectedId,
      name: node.button?.name || selectedId,
    });
  }

  return (
    <article className="auto-canvas-card auto-trigger-card">
      <div
        className="auto-canvas-top"
        draggable={!locked}
        onDragStart={(event) => {
          if (locked || event.target.closest("button, select, input")) {
            event.preventDefault();
            return;
          }
          onMoveDrag?.(event);
          event.dataTransfer.setData("text/plain", `move:${node.id}`);
          event.dataTransfer.effectAllowed = "move";
        }}
      >
        <h3>Trigger</h3>
        {locked ? null : (
          <button className="block-remove" type="button" data-remove={node.id} aria-label={t("common.delete")}>
            ×
          </button>
        )}
      </div>
      <div className="trigger-type-picks">
        <button
          type="button"
          className={"trigger-type-btn" + (triggerType === "io" ? " active" : "")}
          disabled={locked}
          onClick={() =>
            onPatch({
              triggerType: "io",
              io: { ...emptyIoState(), ...(node.io || {}), side: "inputs", outputs: {} },
            })
          }
        >
          IO trigger
        </button>
        <button
          type="button"
          className={"trigger-type-btn" + (triggerType === "button" ? " active" : "")}
          disabled={locked}
          onClick={() =>
            onPatch({
              triggerType: "button",
              button: node.button || { item_id: "", name: "" },
            })
          }
        >
          Button trigger
        </button>
      </div>
      {triggerType === "io" ? (
        <div className={locked ? "is-locked-io" : ""}>
          <IoBlock
            hideRemove
            inputOnly
            title="IO trigger"
            block={{ id: node.id, kind: "io", payload: { ...emptyIoState(), ...(node.io || {}), side: "inputs" } }}
            onChange={(next) => {
              if (!locked) onPatch({ io: { ...next.payload, side: "inputs", outputs: {} } });
            }}
          />
        </div>
      ) : null}
      {triggerType === "button" ? (
        <label className="auto-button-field">
          <span>{t("auto.monitorButton")}</span>
          <FilterSelect
            disabled={locked}
            value={selectedId}
            placeholder={options.length ? t("auto.pickButton") : t("auto.noButton")}
            emptyLabel={options.length ? t("auto.pickButton") : t("auto.noButton")}
            allowEmpty
            options={options.map((item) => ({
              value: item.item_id,
              label: item.name || item.item_id,
            }))}
            onChange={(itemId) => {
              const item = options.find((row) => row.item_id === itemId);
              onPatch({
                button: item
                  ? { item_id: item.item_id, name: item.name || item.item_id }
                  : { item_id: "", name: "" },
              });
            }}
          />
        </label>
      ) : null}
    </article>
  );
}

function BatteryCanvasCard({ node, onPatch, onMoveDrag, locked = false }) {
  const { t } = usePrefs();
  const status = batteryStatus(node);

  return (
    <article className="auto-canvas-card auto-trigger-card auto-battery-card">
      <div
        className="auto-canvas-top"
        draggable={!locked}
        onDragStart={(event) => {
          if (locked || event.target.closest("button, select, input")) {
            event.preventDefault();
            return;
          }
          onMoveDrag?.(event);
          event.dataTransfer.setData("text/plain", `move:${node.id}`);
          event.dataTransfer.effectAllowed = "move";
        }}
      >
        <h3>Battery</h3>
        {locked ? null : (
          <button className="block-remove" type="button" data-remove={node.id} aria-label={t("common.delete")}>
            ×
          </button>
        )}
      </div>
      <label className="auto-button-field">
        <span>{t("auto.status")}</span>
        <select
          disabled={locked}
          value={status ? "true" : "false"}
          onChange={(event) => onPatch({ status: event.target.value === "true" })}
        >
          <option value="true">true</option>
          <option value="false">false</option>
        </select>
      </label>
    </article>
  );
}

export function AutoConditionWorkspace({
  tasks,
  groups,
  surfaces = [],
  buttons = [],
  onChange,
  onEditCanvas,
  locked = false,
  focusWindowNo = 0,
}) {
  const { t } = usePrefs();
  const [lockedPage, setLockedPage] = useState(1);
  const [windowQuery, setWindowQuery] = useState("");
  const [readyFilter, setReadyFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState([]);
  const [taskFilter, setTaskFilter] = useState([]);
  const [activeDrop, setActiveDrop] = useState("");
  const [dragging, setDragging] = useState(false);
  const [dragKind, setDragKind] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const [triggerOpen, setTriggerOpen] = useState(false);
  const [taskCardsOpen, setTaskCardsOpen] = useState(false);
  const [editingSurfaceId, setEditingSurfaceId] = useState("");
  const [surfaceDraft, setSurfaceDraft] = useState(null);
  const [jumpTarget, setJumpTarget] = useState(null);
  const viewportRef = useRef(null);
  const failCursorRef = useRef(0);
  const panRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const viewRef = useRef({ zoom: 1, pan: { x: 0, y: 0 } });
  viewRef.current = { zoom, pan };

  const taskMap = new Map(tasks.map((task) => [task.id, task]));
  const numberedGroups = assignWindowNos(groups);
  const boardSurfaces = normalizeSurfaces(surfaces, numberedGroups);
  const groupByWindow = new Map(numberedGroups.map((group) => [group.windowNo, group]));

  function emit(nextGroups, nextSurfaces = boardSurfaces) {
    const sequenced = resequenceSurfaces(nextSurfaces);
    const groupsOut = assignWindowNos(shiftGroupsWithSurfaces(nextSurfaces, sequenced, nextGroups));
    onChange({ groups: groupsOut, surfaces: coverSurfaces(sequenced, groupsOut) });
  }

  function parsePayload(data) {
    if (data === "trigger-node") return { mode: "create-trigger" };
    if (data === "battery-node") return { mode: "create-battery" };
    if (data.startsWith("task-node:")) return { mode: "create", taskId: data.slice(10) };
    if (data.startsWith("move:")) return { mode: "move", id: data.slice(5) };
    return null;
  }

  function applyDrop(event) {
    event.preventDefault();
    setActiveDrop("");
    setDragging(false);
    setDragKind("");
    if (locked) return;
    const zone = event.target.closest("[data-drop-key]");
    if (!zone || zone.classList.contains("is-closed")) return;
    const payload = parsePayload(event.dataTransfer.getData("text/plain"));
    if (!payload) return;

    const newGroup = zone.dataset.dropNewGroup === "1";
    const groupId = zone.dataset.dropGroup || "";
    const beforeId = zone.dataset.dropBefore || "";
    const accept = zone.dataset.dropAccept || "both";
    const slotWindow = Number(zone.dataset.dropWindow);

    if (payload.mode === "move" && beforeId === payload.id && !newGroup) return;

    let next = cloneGroups(numberedGroups);
    let child = null;
    if (payload.mode === "create-trigger") {
      child = createTriggerNode();
    } else if (payload.mode === "create-battery") {
      child = createBatteryNode();
    } else if (payload.mode === "create") {
      const task = taskMap.get(payload.taskId);
      if (!task) return;
      child = { id: newId(), kind: "task", taskId: task.id };
    } else {
      const taken = takeNode(next, payload.id);
      next = taken.groups;
      child = taken.node;
      if (!child) return;
    }

    const kind = isConditionNode(child) ? "trigger" : "task";
    if (accept !== "both" && accept !== kind) return;

    if (newGroup || !groupId) {
      const windowNo =
        Number.isFinite(slotWindow) && slotWindow > 0
          ? slotWindow
          : (numberedGroups.reduce((max, item) => Math.max(max, item.windowNo || 0), 0) || 0) + 1;
      const existing = next.find((item) => item.windowNo === windowNo);
      if (existing) {
        if (!canPlace(existing, child, "")) return;
        next = next.map((item) => (item.id === existing.id ? insertIntoGroup(item, child, "") : item));
        emit(next);
        return;
      }
      next.push(createGroup([child], windowNo));
      emit(next);
      return;
    }

    const index = next.findIndex((item) => item.id === groupId);
    if (index < 0) {
      next.push(createGroup([child], Number.isFinite(slotWindow) && slotWindow > 0 ? slotWindow : undefined));
      emit(next);
      return;
    }

    const group = next[index];
    if (!canPlace(group, child, beforeId)) return;
    next[index] = insertIntoGroup(group, child, beforeId);
    emit(next);
  }

  function patchNode(id, patch) {
    if (locked) return;
    emit(
      numberedGroups.map((group) => ({
        ...group,
        nodes: group.nodes.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      }))
    );
  }

  function patchSurface(surfaceId, patch) {
    emit(
      numberedGroups,
      boardSurfaces.map((item) => (item.id === surfaceId ? { ...item, ...patch } : item))
    );
  }

  function beginEditSurface(surface) {
    setEditingSurfaceId(surface.id);
    setSurfaceDraft({
      name: surface.name,
      start: surface.start,
      count: surface.count,
      rows: surface.rows,
    });
  }

  function cancelEditSurface() {
    setEditingSurfaceId("");
    setSurfaceDraft(null);
  }

  function saveEditSurface(surface) {
    if (!surfaceDraft) {
      cancelEditSurface();
      return;
    }
    patchSurface(surface.id, {
      name: String(surfaceDraft.name || "").trim() || surface.name,
      start: clampInt(surfaceDraft.start, 1, 9999, surface.start),
      count: clampInt(surfaceDraft.count, MIN_SURFACE_COUNT, MAX_SURFACE_COUNT, surface.count),
      rows: clampInt(surfaceDraft.rows, MIN_SURFACE_ROWS, MAX_SURFACE_ROWS, surface.rows),
    });
    cancelEditSurface();
  }

  function addSurface() {
    const last = boardSurfaces[boardSurfaces.length - 1];
    const start = last ? last.start + last.count : 1;
    emit(numberedGroups, [
      ...boardSurfaces,
      {
        id: newId(),
        name: `Canvas ${boardSurfaces.length + 1}`,
        start,
        count: DEFAULT_SURFACE_COUNT,
        rows: last?.rows || DEFAULT_SURFACE_ROWS,
      },
    ]);
  }

  function removeSurface(surfaceId) {
    if (boardSurfaces.length < 2) return;
    const index = boardSurfaces.findIndex((item) => item.id === surfaceId);
    if (index < 0) return;
    const removed = boardSurfaces[index];
    const start = Number(removed.start) || 1;
    const count = Number(removed.count) || 0;
    const end = start + count - 1;
    const nextGroups = numberedGroups.filter((group) => {
      const windowNo = Number(group.windowNo) || 0;
      return windowNo < start || windowNo > end;
    });
    const nextSurfaces = boardSurfaces.filter((item) => item.id !== surfaceId);
    if (editingSurfaceId === surfaceId) cancelEditSurface();
    emit(nextGroups, nextSurfaces);
  }

  useLayoutEffect(() => {
    if (locked || !focusWindowNo) {
      setJumpTarget(null);
      return undefined;
    }
    const viewport = viewportRef.current;
    const windowNode = viewport?.querySelector(`[data-window-no="${focusWindowNo}"]`);
    const surface = windowNode?.closest(".auto-canvas-surface");
    if (!viewport || !surface) return undefined;
    const viewRect = viewport.getBoundingClientRect();
    const surfaceRect = surface.getBoundingClientRect();
    const { pan: currentPan } = viewRef.current;
    setPan({
      x: currentPan.x + (viewRect.left + 20 - surfaceRect.left),
      y: currentPan.y + (viewRect.top + 16 - surfaceRect.top),
    });
    setJumpTarget({ windowNo: Number(focusWindowNo), surfaceId: surface.dataset.surfaceId || "" });
    const timer = window.setTimeout(() => setJumpTarget(null), 2600);
    return () => window.clearTimeout(timer);
  }, [locked, focusWindowNo]);

  function startMoveDrag(event, node) {
    if (locked || isFormControl(event.target)) {
      event.preventDefault();
      return;
    }
    setDragKind(isConditionNode(node) ? "trigger" : "task");
    event.dataTransfer.setData("text/plain", `move:${node.id}`);
    event.dataTransfer.effectAllowed = "move";
  }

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

  useLayoutEffect(() => {
    if (locked) return undefined;
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    function onWheel(event) {
      if (event.target.closest(".auto-task-scroll")) return;
      event.preventDefault();
      const { zoom: currentZoom } = viewRef.current;
      const next = clampZoom(currentZoom + (event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP));
      if (next === currentZoom) return;
      zoomAtPoint(next, event.clientX, event.clientY);
    }
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [locked, zoomAtPoint]);

  const filledGroups = numberedGroups
    .filter((group) => Array.isArray(group.nodes) && group.nodes.length)
    .sort((a, b) => (Number(a.windowNo) || 0) - (Number(b.windowNo) || 0));
  const readyCount = filledGroups.filter((group) => isAutoWindowReady(group, taskMap)).length;
  const failCount = filledGroups.length - readyCount;
  const missingTaskLabel = t("auto.taskDeleted");
  const taskOptions = [];
  const seenTaskNames = new Set();
  for (const group of filledGroups) {
    for (const name of taskNamesInGroup(group, taskMap, missingTaskLabel)) {
      if (!name || seenTaskNames.has(name)) continue;
      seenTaskNames.add(name);
      taskOptions.push({ value: name, label: name });
    }
  }
  taskOptions.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" }));
  const queryText = windowQuery.trim().toLowerCase();
  const visibleGroups = filledGroups.filter((group) => {
    if (queryText && !windowHaystack(group, taskMap).includes(queryText)) return false;
    const ready = isAutoWindowReady(group, taskMap);
    if (readyFilter === "pass" && !ready) return false;
    if (readyFilter === "fail" && ready) return false;
    if (kindFilter.length && !kindFilter.includes(conditionKind(group))) return false;
    if (taskFilter.length && !taskNamesInGroup(group, taskMap, missingTaskLabel).some((name) => taskFilter.includes(name))) return false;
    return true;
  });
  const lockedPageCount = pageCountForLength(visibleGroups.length, AUTO_LOCKED_PAGE_SIZE);

  useEffect(() => {
    setLockedPage((page) => Math.min(page, lockedPageCount));
  }, [lockedPageCount]);

  function onPointerDown(event) {
    if (event.target.closest(".canvas-controls, button, input, select, textarea, label")) return;
    const onEmpty =
      event.target === event.currentTarget ||
      event.target.classList?.contains("canvas-surface") ||
      event.target.classList?.contains("canvas-board") ||
      event.target.classList?.contains("canvas-world") ||
      event.target.classList?.contains("auto-groups") ||
      event.target.classList?.contains("auto-canvas-surface");
    const middle = event.button === 1;
    const altPan = event.button === 0 && event.altKey;
    if (!middle && !altPan && !onEmpty) return;
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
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
    if (!panRef.current.active) return;
    setPan({
      x: panRef.current.originX + (event.clientX - panRef.current.startX),
      y: panRef.current.originY + (event.clientY - panRef.current.startY),
    });
  }

  function onPointerUp(event) {
    if (!panRef.current.active) return;
    panRef.current.active = false;
    setPanning(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  }

  function zoomBy(step) {
    const { zoom: currentZoom } = viewRef.current;
    const next = clampZoom(currentZoom + step);
    if (next === currentZoom) return;
    const viewport = viewportRef.current;
    if (!viewport) {
      setZoom(next);
      return;
    }
    const rect = viewport.getBoundingClientRect();
    zoomAtPoint(next, rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  function onDragOver(event) {
    event.preventDefault();
    const zone = event.target.closest("[data-drop-key]");
    if (!zone || zone.classList.contains("is-closed")) {
      if (activeDrop) setActiveDrop("");
      return;
    }
    const key = zone.dataset.dropKey || "";
    if (activeDrop !== key) setActiveDrop(key);
  }

  const preview = {
    groups: numberedGroups.map((group) => ({
      window: `window${group.windowNo}`,
      nodes: group.nodes.map((node, index) => serializePreviewNode(node, taskMap, index, t)),
    })),
  };

  function jumpToFailedWindow() {
    const failed = filledGroups.filter((group) => !isAutoWindowReady(group, taskMap));
    if (!failed.length) return;
    const index = failCursorRef.current % failed.length;
    failCursorRef.current = index + 1;
    onEditCanvas?.(failed[index].windowNo);
  }

  if (locked) {
    const safeLockedPage = clampPage(lockedPage, lockedPageCount);
    const pageStart = (safeLockedPage - 1) * AUTO_LOCKED_PAGE_SIZE;
    const pageGroups = visibleGroups.slice(pageStart, pageStart + AUTO_LOCKED_PAGE_SIZE);
    return (
      <div className="blocks-layout is-locked-auto auto-locked-layout">
        <div className="auto-locked-view">
          <div className="task-filter-bar">
            <label className="task-search">
              <div className="task-search-box">
                <span className="task-search-icon" aria-hidden="true">
                  <svg viewBox="0 0 16 16">
                    <circle cx="7" cy="7" r="4.25" />
                    <path d="M10.2 10.2L13.5 13.5" />
                  </svg>
                </span>
                <input
                  type="search"
                  value={windowQuery}
                  placeholder={t("auto.searchPh")}
                  aria-label={t("auto.search")}
                  onChange={(event) => {
                    setWindowQuery(event.target.value);
                    setLockedPage(1);
                  }}
                />
                {windowQuery ? (
                  <button
                    className="task-search-clear"
                    type="button"
                    aria-label={t("common.clear")}
                    onClick={() => {
                      setWindowQuery("");
                      setLockedPage(1);
                    }}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M4 4l8 8M12 4l-8 8" />
                    </svg>
                  </button>
                ) : null}
              </div>
            </label>
            <div className="task-filter-group">
              <FilterSelect
                searchable={false}
                value={readyFilter === "all" ? "" : readyFilter}
                clearable
                placeholder={t("semi.colStatus")}
                options={[
                  { value: "pass", label: t("auto.readyPass") },
                  { value: "fail", label: t("auto.readyFail") },
                ]}
                onChange={(value) => {
                  setReadyFilter(value || "all");
                  setLockedPage(1);
                }}
              />
            </div>
            <div className="task-filter-group">
              <FilterSelect
                multiple
                searchable={false}
                clearable
                value={kindFilter}
                placeholder={t("auto.filterKind")}
                options={[
                  { value: "io", label: t("auto.filterIo") },
                  { value: "button", label: t("auto.filterButton") },
                  { value: "battery", label: t("auto.filterBattery") },
                ]}
                onChange={(value) => {
                  setKindFilter(Array.isArray(value) ? value : []);
                  setLockedPage(1);
                }}
              />
            </div>
            <div className="task-filter-group is-wide">
              <FilterSelect
                multiple
                searchable={false}
                clearable
                value={taskFilter}
                placeholder={t("auto.filterTask")}
                options={taskOptions}
                onChange={(value) => {
                  setTaskFilter(Array.isArray(value) ? value : []);
                  setLockedPage(1);
                }}
              />
            </div>
            <button
              className="btn btn-ghost task-filter-clear"
              type="button"
              disabled={!windowQuery.trim() && readyFilter === "all" && !kindFilter.length && !taskFilter.length}
              onClick={() => {
                setWindowQuery("");
                setReadyFilter("all");
                setKindFilter([]);
                setTaskFilter([]);
                setLockedPage(1);
              }}
            >
              {t("common.clearAll")}
            </button>
          </div>
          <div className="auto-locked-groups">
            {pageGroups.length ? (
              pageGroups.map((group) => {
                const windowReady = isAutoWindowReady(group, taskMap);
                return (
                  <article
                    key={group.id}
                    className={"auto-locked-window" + (windowReady ? " is-ready" : " is-incomplete")}
                    title={t("auto.editCanvas")}
                    onDoubleClick={() => onEditCanvas?.(group.windowNo)}
                  >
                    <div className="auto-locked-window-head">
                      <h3>window{group.windowNo}</h3>
                      <div
                        className="auto-locked-window-status"
                        aria-label={windowReady ? t("auto.windowReady") : t("auto.windowIncomplete")}
                      >
                        <span
                          className={"auto-locked-window-icon" + (windowReady ? " is-ok" : " is-bad")}
                          aria-hidden="true"
                        >
                          {windowReady ? "✓" : "✗"}
                        </span>
                      </div>
                    </div>
                    <ul className="auto-locked-window-list">
                      {group.nodes.map((node) => (
                        <li key={node.id}>
                          {isTriggerNode(node)
                            ? triggerSummary(node)
                            : isBatteryNode(node)
                              ? batterySummary(node)
                              : taskMap.get(node.taskId)?.name || t("auto.taskDeleted")}
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })
            ) : (
              <p className="section-help auto-locked-empty">
                {filledGroups.length ? t("auto.emptyFilter") : t("auto.noFilled")}
              </p>
            )}
          </div>
          {lockedPageCount > 1 ? (
            <IotPager
              page={safeLockedPage}
              pageCount={lockedPageCount}
              onPageChange={setLockedPage}
              ariaLabel={t("auto.pager")}
            />
          ) : null}
          <aside className="auto-ready-dock" aria-label={t("auto.readySummary")}>
            <div className="auto-ready-stat">
              <strong>{filledGroups.length}</strong>
              <span>{t("auto.readyTotal")}</span>
            </div>
            <div className="auto-ready-stat is-pass">
              <strong>{readyCount}</strong>
              <span>{t("auto.readyPass")}</span>
            </div>
            <button
              type="button"
              className={"auto-ready-stat is-fail" + (failCount ? " is-live" : "")}
              disabled={!failCount}
              title={failCount ? t("auto.readyFailJump") : t("auto.readyFail")}
              onClick={jumpToFailedWindow}
            >
              <strong>{failCount}</strong>
              <span>{t("auto.readyFail")}</span>
            </button>
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        "blocks-layout auto-condition-layout" + (dragging ? " is-dragging" : "")
      }
      onDragStart={() => {
        if (!locked) setDragging(true);
      }}
      onDragEnd={() => {
        setDragging(false);
        setDragKind("");
        setActiveDrop("");
      }}
    >
      <aside className="toolbox">
        <button
          type="button"
          className={"mon-cat-toggle is-tools" + (triggerOpen ? " is-open" : "")}
          aria-expanded={triggerOpen}
          onClick={() => setTriggerOpen((open) => !open)}
        >
          <span className="mon-cat-label">
            <span className="mon-cat-mark" aria-hidden="true" />
            <span className="mon-cat-name">{t("auto.trigger")}</span>
            <span className="mon-cat-count">2</span>
          </span>
          <span className="mon-cat-chevron" aria-hidden="true">▾</span>
        </button>
        {triggerOpen ? (
          <div className="mon-cat-body is-tools">
            <div className="toolbox-order">{t("auto.triggerHint")}</div>
            <div
              className="toolbox-item kind-io"
              draggable
              title={t("auto.dragFirst")}
              onDragStart={(event) => {
                setDragKind("trigger");
                event.dataTransfer.setData("text/plain", "trigger-node");
                event.dataTransfer.effectAllowed = "copy";
              }}
            >
              <strong>Trigger</strong>
              <span>{t("auto.ioOrButton")}</span>
            </div>
            <div
              className="toolbox-item kind-wait"
              draggable
              title={t("auto.dragFirst")}
              onDragStart={(event) => {
                setDragKind("trigger");
                event.dataTransfer.setData("text/plain", "battery-node");
                event.dataTransfer.effectAllowed = "copy";
              }}
            >
              <strong>Battery</strong>
              <span>{t("auto.batteryState")}</span>
            </div>
          </div>
        ) : null}
        <button
          type="button"
          className={"mon-cat-toggle is-drawing" + (taskCardsOpen ? " is-open" : "")}
          aria-expanded={taskCardsOpen}
          onClick={() => setTaskCardsOpen((open) => !open)}
        >
          <span className="mon-cat-label">
            <span className="mon-cat-mark" aria-hidden="true" />
            <span className="mon-cat-name">{t("auto.taskCards")}</span>
            <span className="mon-cat-count">{tasks.length}</span>
          </span>
          <span className="mon-cat-chevron" aria-hidden="true">▾</span>
        </button>
        {taskCardsOpen ? (
          <div className="mon-cat-body is-drawing">
            <div className="toolbox-order">{t("auto.taskCardsHint")}</div>
            {tasks.length === 0 ? (
              <p className="section-help">{t("auto.noCards")}</p>
            ) : (
              tasks.map((task) => (
                <article
                  key={task.id}
                  className="auto-tool-card"
                  draggable
                  title={t("auto.dragCanvas")}
                  onDragStart={(event) => {
                    setDragKind("task");
                    event.dataTransfer.setData("text/plain", `task-node:${task.id}`);
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                >
                  <h3>{task.name}</h3>
                  <div className="meta">{t("semi.blocks", { n: countBlocks(task.blocks) })}</div>
                </article>
              ))
            )}
          </div>
        ) : null}
      </aside>

      <section
        className={"workspace canvas-viewport" + (panning ? " is-panning" : "") + (dragging ? " is-dragging" : "")}
        ref={viewportRef}
        onDragOver={onDragOver}
        onDrop={applyDrop}
        onClick={(event) => {
          if (locked) return;
          const id = event.target.closest("[data-remove]")?.dataset.remove;
          if (!id) return;
          emit(
            numberedGroups
              .map((group) => ({ ...group, nodes: group.nodes.filter((item) => item.id !== id) }))
              .filter((group) => group.nodes.length)
          );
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
              title={t("block.zoomOut")}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                zoomBy(-ZOOM_STEP);
              }}
            >
              −
            </button>
            <button
              className="btn btn-ghost canvas-btn zoom-label"
              type="button"
              title={t("block.zoomReset")}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              className="btn btn-ghost canvas-btn"
              type="button"
              title={t("block.zoomIn")}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                zoomBy(ZOOM_STEP);
              }}
            >
              +
            </button>
            {locked ? null : (
              <button
                className="btn btn-ghost canvas-btn"
                type="button"
                title={t("auto.addSurface")}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  addSurface();
                }}
              >
                {t("auto.addSurface")}
              </button>
            )}
          </div>
        </CanvasControls>
        <div className="canvas-hint">{t("auto.canvasHint")}</div>
        <div
          className="canvas-board"
          style={{
            transform:
              zoom === 1
                ? `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px)`
                : `translate(${Math.round(pan.x)}px, ${Math.round(pan.y)}px) scale(${zoom})`,
            transformOrigin: "0 0",
          }}
        >
          {boardSurfaces.map((surface) => (
            <div
              className={
                "canvas-surface auto-canvas-surface" +
                (jumpTarget?.surfaceId === surface.id ? " is-jump-target" : "")
              }
              data-surface-id={surface.id}
              data-jump-label={
                jumpTarget?.surfaceId === surface.id
                  ? t("auto.jumpHere", { window: jumpTarget.windowNo })
                  : undefined
              }
              key={surface.id}
            >
              <div className="auto-surface-bar" onPointerDown={(event) => event.stopPropagation()}>
                {editingSurfaceId === surface.id && surfaceDraft && !locked ? (
                  <>
                    <label className="auto-surface-field">
                      <span>{t("auto.surfaceName")}</span>
                      <input
                        autoFocus
                        value={surfaceDraft.name}
                        onChange={(event) => setSurfaceDraft({ ...surfaceDraft, name: event.target.value })}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            saveEditSurface(surface);
                          }
                          if (event.key === "Escape") {
                            event.preventDefault();
                            cancelEditSurface();
                          }
                        }}
                      />
                    </label>
                    <label className="auto-surface-field is-num">
                      <span>{t("auto.surfaceStart")}</span>
                      <input
                        type="number"
                        min="1"
                        value={surfaceDraft.start}
                        onChange={(event) => setSurfaceDraft({ ...surfaceDraft, start: event.target.value })}
                      />
                    </label>
                    <label className="auto-surface-field is-num">
                      <span>{t("auto.surfaceCount")}</span>
                      <input
                        type="number"
                        min={MIN_SURFACE_COUNT}
                        max={MAX_SURFACE_COUNT}
                        value={surfaceDraft.count}
                        onChange={(event) => setSurfaceDraft({ ...surfaceDraft, count: event.target.value })}
                      />
                    </label>
                    <label className="auto-surface-field is-num">
                      <span>{t("auto.surfaceRows")}</span>
                      <input
                        type="number"
                        min={MIN_SURFACE_ROWS}
                        max={MAX_SURFACE_ROWS}
                        value={surfaceDraft.rows}
                        onChange={(event) => setSurfaceDraft({ ...surfaceDraft, rows: event.target.value })}
                      />
                    </label>
                    <button className="btn btn-primary" type="button" onClick={() => saveEditSurface(surface)}>
                      {t("common.save")}
                    </button>
                    <button className="btn btn-ghost" type="button" onClick={cancelEditSurface}>
                      {t("common.cancel")}
                    </button>
                    {boardSurfaces.length < 2 ? null : (
                      <button className="btn btn-ghost" type="button" onClick={() => removeSurface(surface.id)}>
                        {t("auto.removeSurface")}
                      </button>
                    )}
                  </>
                ) : (
                  <h2
                    className={"auto-surface-title" + (locked ? "" : " is-editable")}
                    title={locked ? surface.name : t("auto.surfaceEdit")}
                    onDoubleClick={() => {
                      if (!locked) beginEditSurface(surface);
                    }}
                  >
                    {surface.name}
                  </h2>
                )}
              </div>
              <div className="stack canvas-world auto-canvas-world">
                <div className="auto-groups" style={{ "--auto-panel-rows": surface.rows }}>
                  {Array.from({ length: surface.count }, (_, slot) => {
                    const windowNo = surface.start + slot;
                    const group = groupByWindow.get(windowNo);
                    const jumpWindow = Number(jumpTarget?.windowNo) === Number(windowNo);
                    if (!group) {
                      return (
                        <div
                          className={"auto-group-col" + (jumpWindow ? " is-jump-window" : "")}
                          data-window-no={windowNo}
                          key={`empty-${surface.id}-${windowNo}`}
                        >
                          <div className="nest-panel under-main auto-seq-panel is-empty">
                            <div className="nest-title">window{windowNo}</div>
                            <DropZone
                              variant="empty"
                              newGroup
                              windowNo={windowNo}
                              dragKind={dragKind}
                              active={activeDrop === `new:${windowNo}:end`}
                              label={t("auto.emptyWindow")}
                            />
                          </div>
                        </div>
                      );
                    }
                    const hasCondition = group.nodes.some(isConditionNode);
                    const conditionNode = group.nodes.find(isConditionNode);
                    const taskNodes = group.nodes.filter((node) => !isConditionNode(node));
                    const scrollTasks = taskNodes.length >= 2;
                    return (
                      <div
                        className={"auto-group-col" + (jumpWindow ? " is-jump-window" : "")}
                        data-window-no={windowNo}
                        key={group.id}
                      >
                        <div className="nest-panel under-main auto-seq-panel">
                          <div className="nest-title">window{windowNo}</div>
                          {conditionNode ? (
                            <>
                              <DropZone
                                groupId={group.id}
                                beforeId={conditionNode.id}
                                windowNo={windowNo}
                                accept="trigger"
                                dragKind={dragKind}
                                edge
                                active={activeDrop === `g:${windowNo || group.id}:${conditionNode.id}`}
                              />
                              <div className="workspace-block auto-task-node auto-trigger-node">
                                {isTriggerNode(conditionNode) ? (
                                  <TriggerCanvasCard
                                    node={conditionNode}
                                    buttons={buttons}
                                    locked={locked}
                                    onPatch={(patch) => patchNode(conditionNode.id, patch)}
                                    onMoveDrag={() => setDragKind("trigger")}
                                  />
                                ) : (
                                  <BatteryCanvasCard
                                    node={conditionNode}
                                    locked={locked}
                                    onPatch={(patch) => patchNode(conditionNode.id, patch)}
                                    onMoveDrag={() => setDragKind("trigger")}
                                  />
                                )}
                              </div>
                            </>
                          ) : null}
                          <div
                            className={"auto-task-list" + (scrollTasks ? " is-scroll auto-task-scroll" : "")}
                            onWheel={(event) => {
                              if (scrollTasks) event.stopPropagation();
                            }}
                            onPointerDown={(event) => event.stopPropagation()}
                          >
                            {taskNodes.map((node, taskIndex) => {
                              const task = taskMap.get(node.taskId);
                              const firstAccept = !hasCondition && taskIndex === 0 ? "both" : "task";
                              return (
                                <div key={node.id}>
                                  <DropZone
                                    groupId={group.id}
                                    beforeId={node.id}
                                    windowNo={windowNo}
                                    accept={firstAccept}
                                    dragKind={dragKind}
                                    edge={taskIndex === 0 || taskIndex === taskNodes.length - 1}
                                    active={activeDrop === `g:${windowNo || group.id}:${node.id}`}
                                  />
                                  <div
                                    className="workspace-block auto-task-node"
                                    draggable={!locked}
                                    onDragStart={(event) => startMoveDrag(event, node)}
                                  >
                                    <article className={"auto-canvas-card" + (task ? "" : " is-missing")}>
                                      <div className="auto-canvas-top">
                                        <h3>{task?.name || t("auto.taskDeleted")}</h3>
                                        {locked ? null : (
                                          <button className="block-remove" type="button" data-remove={node.id} aria-label={t("common.delete")}>
                                            ×
                                          </button>
                                        )}
                                      </div>
                                      <p className="auto-task-meta">
                                        {task ? t("semi.blocks", { n: countBlocks(task.blocks) }) : t("auto.noTaskData")}
                                      </p>
                                    </article>
                                  </div>
                                </div>
                              );
                            })}
                            <DropZone
                              groupId={group.id}
                              windowNo={windowNo}
                              accept={hasCondition || taskNodes.length ? "task" : "both"}
                              dragKind={dragKind}
                              edge
                              active={activeDrop === `g:${windowNo || group.id}:end`}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <aside className="preview-panel">
        <div className="section-title">Auto Condition JSON</div>
        <p className="section-help ui-hint">{t("auto.jsonHelp")}</p>
        <pre className="code-preview">{JSON.stringify(preview, null, 2)}</pre>
      </aside>
    </div>
  );
}
