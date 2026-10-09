import { createGate } from "../../store/asyncGate.js";
import { createJsonStore } from "../../store/jsonStore.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { buildTaskCardJson, isIoChosen, sanitizeIoState, serializeIoBlock } from "@aitech/shared";
import { getAmrDataTaskJsonByNames, getAmrUiOperatorStatuses, listAmrUiOperators, saveAmrOrderRunAuto, updateAmrOrderRunAutoStatuses } from "../../db/mysql.js";
import * as tasksService from "../tasks/tasks.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const store = createJsonStore(path.resolve(__dirname, "../../../data/auto-condition.json"), {
  groups: [],
});

function sanitizeTriggerType(value) {
  if (value === "io" || value === "button") return value;
  return "";
}

function sanitizeBatteryStatus(value) {
  if (value === false || value === "false" || value === 0 || value === "0") return false;
  return true;
}

function sanitizeButton(item) {
  return {
    item_id: String(item?.button?.item_id || item?.button?.id || "").trim().slice(0, 64),
    name: String(item?.button?.name || "").trim().slice(0, 191),
  };
}

function isConditionKind(kind) {
  return kind === "trigger" || kind === "battery";
}

function sanitizeNode(item) {
  const id = String(item?.id || randomUUID());
  if (item?.kind === "trigger") {
    const triggerType = sanitizeTriggerType(item?.triggerType);
    const io = sanitizeIoState(item?.io || {});
    if (triggerType === "io") {
      io.side = "inputs";
      io.outputs = {};
    }
    return { id, kind: "trigger", triggerType, io, button: sanitizeButton(item) };
  }
  if (item?.kind === "battery") {
    return { id, kind: "battery", status: sanitizeBatteryStatus(item?.status) };
  }
  const taskId = String(item?.taskId || "").trim();
  if (!taskId) return null;
  return { id, kind: "task", taskId };
}

function sanitizeGroupNodes(nodes) {
  const cleaned = (Array.isArray(nodes) ? nodes : []).map(sanitizeNode).filter(Boolean);
  const conditions = cleaned.filter((item) => isConditionKind(item.kind));
  const tasks = cleaned.filter((item) => !isConditionKind(item.kind));
  const primary = conditions[0] ? [conditions[0], ...tasks] : tasks;
  const extraGroups = conditions.slice(1).map((condition) => ({
    id: randomUUID(),
    nodes: [condition],
  }));
  return { nodes: primary, extraGroups };
}

function readWindowNo(item) {
  const n = Number(item?.windowNo ?? item?.window_no ?? item?.windowIndex ?? item?.window_index);
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : 0;
}

function nextWindowNo(used) {
  let n = 1;
  while (used.has(n)) n += 1;
  used.add(n);
  return n;
}

function sanitizeGroups(input = {}) {
  const rawGroups = Array.isArray(input.groups)
    ? input.groups
    : Array.isArray(input.nodes) && input.nodes.length
    ? [{ id: randomUUID(), nodes: input.nodes }]
      : [];

  const groups = [];
  for (const group of rawGroups) {
    const { nodes, extraGroups } = sanitizeGroupNodes(group?.nodes);
    if (nodes.length) {
      groups.push({
        id: String(group?.id || randomUUID()),
        windowNo: readWindowNo(group),
        nodes,
        maMode: Boolean(group?.maMode ?? group?.ma_mode),
        runMode: String(group?.runMode || group?.run_mode || "auto").trim() === "manual" ? "manual" : "auto",
        hiddenButtonId: String(group?.hiddenButtonId || group?.hidden_button_id || "").trim().slice(0, 64),
      });
    }
    groups.push(
      ...extraGroups.map((extra) => ({
        ...extra,
        windowNo: 0,
        maMode: false,
        runMode: "auto",
        hiddenButtonId: "",
      }))
    );
  }
  const used = new Set();
  const numbered = groups.map((group) => {
    let windowNo = group.windowNo;
    if (!windowNo || used.has(windowNo)) windowNo = nextWindowNo(used);
    else used.add(windowNo);
    return { ...group, windowNo };
  });
  numbered.sort((a, b) => a.windowNo - b.windowNo);
  return numbered;
}

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeSurfaces(input = {}, groups = []) {
  const raw = Array.isArray(input.surfaces) ? input.surfaces : [];
  const maxWindow = groups.reduce((max, group) => Math.max(max, Number(group.windowNo) || 0), 0);
  let list = raw.map((item, index) => ({
    id: String(item?.id || randomUUID()),
    name: String(item?.name || `Canvas ${index + 1}`).trim().slice(0, 64) || `Canvas ${index + 1}`,
    start: clampInt(item?.start, 1, 9999, 0),
    count: clampInt(item?.count ?? item?.windowCount, 1, 200, 20),
    rows: clampInt(item?.rows ?? item?.panelRows, 1, 40, 5),
  }));
  if (!list.length) {
    const total = Math.max(20, maxWindow || 20);
    let start = 1;
    let index = 1;
    while (start <= total) {
      list.push({
        id: randomUUID(),
        name: `Canvas ${index}`,
        start,
        count: 20,
        rows: 5,
      });
      start += 20;
      index += 1;
    }
  }
  list.sort((a, b) => a.start - b.start);
  let cursor = 1;
  for (const surface of list) {
    if (!surface.start || surface.start < cursor) surface.start = cursor;
    cursor = surface.start + surface.count;
  }
  const last = list[list.length - 1];
  const lastEnd = last.start + last.count - 1;
  if (maxWindow > lastEnd) last.count += maxWindow - lastEnd;
  return list;
}

export async function get() {
  const data = store.read() || {};
  let buttons = [];
  try {
    buttons = await listAmrUiOperators("button");
  } catch {
    buttons = [];
  }
  const groups = sanitizeGroups(data);
  return { groups, surfaces: sanitizeSurfaces(data, groups), buttons };
}

function isIoTriggerReady(io = {}) {
  const deviceId = String(io.deviceId || "").trim();
  if (!deviceId) return false;
  const inputs = io.inputs || {};
  return Object.values(inputs).some(isIoChosen);
}

function isTriggerNodeReady(node) {
  if (!node || node.kind !== "trigger") return false;
  if (node.triggerType === "io") return isIoTriggerReady(node.io || {});
  if (node.triggerType === "button") return Boolean(String(node.button?.item_id || "").trim());
  return false;
}

function isAutoWindowReady(group, taskMap) {
  if (!group || !Array.isArray(group.nodes) || !group.nodes.length) return false;
  const nodes = group.nodes;
  const first = nodes[0];
  if (first?.kind !== "trigger" && first?.kind !== "battery") return false;
  if (nodes.slice(1).some((node) => node.kind !== "task")) return false;
  const taskNodes = nodes.filter((node) => node.kind === "task");
  if (!taskNodes.length) return false;
  if (!taskNodes.every((node) => taskMap.get(node.taskId))) return false;
  if (first.kind === "trigger") return isTriggerNodeReady(first);
  return true;
}

/** All configured Auto Condition windows must be PASS (same as green ✓ icons). */
export async function assertWindowsReadyForRun() {
  const data = store.read() || {};
  const groups = sanitizeGroups(data);
  if (!groups.length) return { ok: true, failed: [] };
  const taskCards = tasksService.list();
  const taskMap = new Map(taskCards.map((task) => [task.id, task]));
  const failed = [];
  groups.forEach((group, index) => {
    if (!isAutoWindowReady(group, taskMap)) {
      failed.push(String(group.name || `window${index + 1}`).trim() || `window${index + 1}`);
    }
  });
  if (!failed.length) return { ok: true, failed: [] };
  const error = new Error(`Auto condition ยังไม่ผ่าน: ${failed.join(", ")}`);
  error.status = 409;
  error.failedWindows = failed;
  throw error;
}

function serializeTrigger(node) {
  if (!node || node.kind !== "trigger") return null;
  const out = { kind: "trigger", triggerType: node.triggerType || "" };
  if (node.triggerType === "io") {
    out.io = serializeIoBlock({ payload: node.io || {} });
  }
  if (node.triggerType === "button") {
    out.button = {
      item_id: String(node.button?.item_id || "").trim(),
      name: String(node.button?.name || "").trim(),
    };
  }
  return out;
}

function serializeBattery(node) {
  if (!node || node.kind !== "battery") return null;
  return { kind: "battery", status: sanitizeBatteryStatus(node.status) };
}

async function buildWindowRows(groups) {
  const taskCards = tasksService.list();
  const taskById = new Map(taskCards.map((task) => [task.id, task]));
  const missingNames = [];
  for (const group of groups) {
    for (const node of group.nodes) {
      if (node.kind !== "task") continue;
      if (taskById.get(node.taskId)) continue;
      const orphanName = String(node.name || "").trim();
      if (orphanName) missingNames.push(orphanName);
    }
  }
  const jsonByName = missingNames.length ? await getAmrDataTaskJsonByNames(missingNames) : new Map();

  return groups.map((group) => {
    const windowIndex = Number(group.windowNo) || 0;
    const windowName = `window${windowIndex || 1}`;
    const trigger = group.nodes.find((node) => node.kind === "trigger") || null;
    const battery = group.nodes.find((node) => node.kind === "battery") || null;
    const tasks = group.nodes
      .filter((node) => node.kind === "task")
      .map((node) => {
        const card = taskById.get(node.taskId);
        const name = String(card?.name || node.name || "").trim();
        const task_json = card
          ? buildTaskCardJson(card)
          : name
            ? jsonByName.get(name) ?? null
            : null;
        return {
          name,
          taskId: node.taskId,
          task_json,
        };
      });

    return {
      window_name: windowName,
      window_index: windowIndex || 1,
      group_id: group.id,
      order_json: {
        window: windowName,
        groupId: group.id,
        maMode: Boolean(group.maMode),
        runMode: String(group.runMode || "auto") === "manual" ? "manual" : "auto",
        hiddenButtonId: String(group.hiddenButtonId || "").trim(),
        trigger: serializeTrigger(trigger),
        battery: serializeBattery(battery),
        tasks,
      },
    };
  });
}

/** Keep a store snapshot and its amr_order_run_auto write in one turn. */
const withOrderSnapshot = createGate();

/** Rebuild amr_order_run_auto.order_json from current Auto Condition windows + latest Semi auto cards. */
let resyncInflight = null;
let resyncQueued = false;

async function writeOrderRowsFromStore() {
  const data = store.read() || {};
  const groups = sanitizeGroups(data);
  await saveAmrOrderRunAuto(await buildWindowRows(groups));
  return groups.length;
}

export async function resyncOrderRunAuto() {
  if (resyncInflight) {
    resyncQueued = true;
    return resyncInflight;
  }

  resyncInflight = (async () => {
    try {
      return await withOrderSnapshot(() => writeOrderRowsFromStore());
    } finally {
      resyncInflight = null;
      if (resyncQueued) {
        resyncQueued = false;
        await resyncOrderRunAuto();
      }
    }
  })();

  return resyncInflight;
}

function windowStatusForMaMode(runMode, buttonStatus) {
  const manual = String(runMode) === "manual";
  const buttonOn = String(buttonStatus) === "1";
  if (!buttonOn) return manual ? "1" : "3";
  return manual ? "3" : "1";
}

/** Bind amr_order_run_auto.status to hidden-button M/A when Monitor is in Run.
 *  others: "leave" = do not touch windows without M/A (toggle hidden button)
 *          "run"   = set those windows to 3 (Monitor Start) */
export async function applyMaModeRunStatuses({ others = "leave" } = {}) {
  return withOrderSnapshot(() => applyMaModeRunStatusesNow(others));
}

async function applyMaModeRunStatusesNow(others = "leave") {
  const data = store.read() || {};
  const groups = sanitizeGroups(data);
  const buttonIds = [
    ...new Set(
      groups
        .filter((group) => group.maMode && group.hiddenButtonId)
        .map((group) => group.hiddenButtonId)
    ),
  ];
  let statuses = new Map();
  if (buttonIds.length) {
    try {
      statuses = await getAmrUiOperatorStatuses(buttonIds);
    } catch {
      statuses = new Map();
    }
  }
  const updates = groups
    .map((group, index) => {
      const window_name = `window${group.windowNo || index + 1}`;
      if (!group.maMode || !group.hiddenButtonId) {
        if (others === "run") return { window_name, status: "3" };
        if (others === "idle") return { window_name, status: "1" };
        return null;
      }
      const buttonStatus = statuses.get(group.hiddenButtonId) === "1" ? "1" : "0";
      return { window_name, status: windowStatusForMaMode(group.runMode, buttonStatus) };
    })
    .filter(Boolean);
  if (updates.length) await updateAmrOrderRunAutoStatuses(updates);
  return updates;
}

export async function save(input = {}) {
  const groups = sanitizeGroups(input);
  const next = { groups, surfaces: sanitizeSurfaces(input, groups) };
  await withOrderSnapshot(async () => {
    store.write(next);
    await saveAmrOrderRunAuto(await buildWindowRows(next.groups));
  });
  return next;
}
