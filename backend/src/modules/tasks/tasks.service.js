import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { BLOCK_KINDS, OPERATION_CODES, pickTaskChain, TASK_TEMPLATES, applyMapIdToBlocks, buildTypePayload, isIoHolder, parseMapId, sanitizeIoState } from "@aitech/shared";
import { deleteAmrDataTask, upsertAmrDataTask } from "../../db/mysql.js";
import { createJsonStore } from "../../store/jsonStore.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const store = createJsonStore(path.resolve(__dirname, "../../../data/tasks.json"), []);
const KINDS = new Set(BLOCK_KINDS.map((item) => item.kind));

function sanitizePayload(kind, payload = {}) {
  if (kind === "main") {
    const next = { title: String(payload.title || "").trim() || "โปรแกรมหลัก" };
    const taskChain = pickTaskChain(payload.taskChain);
    if (Object.keys(taskChain).length) next.taskChain = taskChain;
    return next;
  }
  if (kind === "task") {
    const next = { name: String(payload.name || "").trim() || "Task ใหม่" };
    if (payload.mapId != null && payload.mapId !== "") {
      const mapId = Number(payload.mapId);
      if (Number.isFinite(mapId)) next.mapId = mapId;
    }
    if (payload.templateId) next.templateId = String(payload.templateId);
    if (payload.collapsed) next.collapsed = true;
    return next;
  }
  if (kind === "set") {
    const next = { name: String(payload.name || "").trim() || "Set" };
    if (payload.collapsed) next.collapsed = true;
    return next;
  }
  if (kind === "wait") {
    const next = { name: String(payload.name || "").trim() || "Wait" };
    if (payload.collapsed) next.collapsed = true;
    return next;
  }
  if (kind === "condition") return { op: "OR" };
  if (kind === "position") return { value: String(payload.value || "") };
  if (kind === "type") {
    const template = TASK_TEMPLATES.find((item) => item.id === payload.templateId);
    if (template) return buildTypePayload(template, payload);
    const code = OPERATION_CODES.includes(payload.code) ? payload.code : "O0";
    return { code };
  }
  if (kind === "io") return sanitizeIoState(payload);
  if (kind === "count") {
    return {
      programId: String(payload.programId || "").trim().slice(0, 64),
      programName: String(payload.programName || "").trim().slice(0, 64),
    };
  }
  if (kind === "wordlamp") {
    return {
      itemId: String(payload.itemId || payload.item_id || "").trim().slice(0, 64),
      name: String(payload.name || "").trim().slice(0, 191),
      value: String(payload.value ?? "").trim().slice(0, 64),
    };
  }
  return {};
}

function sanitizeIo(block) {
  return {
    id: block?.id || randomUUID(),
    kind: "io",
    payload: sanitizePayload("io", block?.payload),
  };
}

function sanitizeWordLamp(block) {
  return {
    id: block?.id || randomUUID(),
    kind: "wordlamp",
    payload: sanitizePayload("wordlamp", block?.payload || block),
  };
}

function sanitizeSetWaitChild(block) {
  if (block?.kind === "wordlamp") return sanitizeWordLamp(block);
  return sanitizeIo(block);
}

function sanitizeStep(block) {
  const kind = ["type", "position"].includes(block?.kind) ? block.kind : null;
  if (!kind) return null;
  return {
    id: block?.id || randomUUID(),
    kind,
    payload: sanitizePayload(kind, block?.payload),
  };
}

function sanitizeTask(block) {
  const steps = [];
  const seen = new Set();
  for (const raw of Array.isArray(block?.steps) ? block.steps : []) {
    const step = sanitizeStep(raw);
    if (!step || seen.has(step.kind)) continue;
    seen.add(step.kind);
    steps.push(step);
  }
  return {
    id: block?.id || randomUUID(),
    kind: "task",
    payload: sanitizePayload("task", block?.payload),
    steps,
  };
}

function sanitizeCondition(block) {
  const op = "OR";
  const rawWait = block?.wait;
  const wait = rawWait?.kind === "wait" ? sanitizeHolder(rawWait) : null;
  return {
    id: block?.id || randomUUID(),
    kind: "condition",
    payload: { op },
    wait,
  };
}

function sanitizeWaitChild(block) {
  if (block?.kind === "io" || block?.kind === "wordlamp") return sanitizeSetWaitChild(block);
  if (block?.kind === "task") return sanitizeTask(block);
  if (block?.kind === "count") return sanitizeCountBlock(block);
  if (block?.kind === "set" || block?.kind === "wait") return sanitizeHolder(block);
  return null;
}

function sanitizeHolder(block) {
  const kind = isIoHolder(block?.kind) ? block.kind : null;
  if (!kind) return null;
  const nested = Array.isArray(block.children)
    ? block.children
    : Array.isArray(block.ios)
      ? block.ios
      : [];
  const holder = {
    id: block?.id || randomUUID(),
    kind,
    payload: sanitizePayload(kind, block?.payload),
    children: nested.map(kind === "wait" ? sanitizeWaitChild : sanitizeSetWaitChild).filter(Boolean),
  };
  if (kind !== "wait") return holder;
  const conditions = [];
  for (const raw of Array.isArray(block.conditions) ? block.conditions : []) {
    if (raw?.kind !== "condition") continue;
    conditions.push(sanitizeCondition(raw));
  }
  holder.conditions = conditions;
  return holder;
}

function sanitizeCountBlock(block) {
  return {
    id: block?.id || randomUUID(),
    kind: "count",
    payload: sanitizePayload("count", block?.payload),
  };
}

function sanitizeChild(block) {
  if (block?.kind === "io") return sanitizeIo(block);
  if (block?.kind === "wordlamp") return sanitizeWordLamp(block);
  if (block?.kind === "task") return sanitizeTask(block);
  if (block?.kind === "count") return sanitizeCountBlock(block);
  if (isIoHolder(block?.kind)) return sanitizeHolder(block);
  return null;
}

/** Main.children keeps Task/IO in placement order */
function sanitizeBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];

  const hasNested =
    blocks.some(
      (block) =>
        block?.kind === "main" ||
        Array.isArray(block?.children) ||
        Array.isArray(block?.tasks)
    );

  if (hasNested) {
    return blocks
      .filter((block) => block?.kind === "main")
      .slice(0, 1)
      .map((block) => {
        let children = [];

        if (Array.isArray(block.children) && block.children.length) {
          children = block.children.map(sanitizeChild).filter(Boolean);
        } else {
          // migrate legacy tasks[] + ios[] → ordered children (tasks then ios)
          for (const rawTask of Array.isArray(block.tasks) ? block.tasks : []) {
            const leftoverIo = (rawTask.steps || []).filter((step) => step?.kind === "io");
            children.push(sanitizeTask(rawTask));
            leftoverIo.forEach((item) => children.push(sanitizeIo(item)));
          }
          for (const rawIo of Array.isArray(block.ios) ? block.ios : []) {
            children.push(sanitizeIo(rawIo));
          }
        }

        return {
          id: block.id || randomUUID(),
          kind: "main",
          payload: sanitizePayload("main", block.payload),
          children,
        };
      });
  }

  const legacy = blocks.filter((block) => KINDS.has(block?.kind) && block.kind !== "main" && block.kind !== "task");
  if (!legacy.length) return [];
  const children = [];
  const taskSteps = [];
  for (const item of legacy) {
    if (item.kind === "io") children.push(sanitizeIo(item));
    else if (item.kind === "type" || item.kind === "position") taskSteps.push(item);
  }
  if (taskSteps.length) {
    children.unshift(sanitizeTask({ steps: taskSteps }));
  }
  return [
    {
      id: randomUUID(),
      kind: "main",
      payload: { title: "โปรแกรมหลัก" },
      children,
    },
  ];
}

export function list() {
  return store.read().map((task) => ({
    ...task,
    blocks: sanitizeBlocks(task.blocks),
  }));
}

export function getById(id) {
  const task = store.read().find((item) => item.id === id) || null;
  if (!task) return null;
  return { ...task, blocks: sanitizeBlocks(task.blocks) };
}

function sanitizeCardColor(value) {
  const raw = String(value || "").trim();
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw)) return "";
  return raw.toLowerCase();
}

function cardLook(input = {}, fallback = {}) {
  return {
    cardFill: sanitizeCardColor(input?.cardFill != null ? input.cardFill : fallback.cardFill),
    cardInk: sanitizeCardColor(input?.cardInk != null ? input.cardInk : fallback.cardInk),
    cardMark: input?.cardMark != null ? Boolean(input.cardMark) : Boolean(fallback.cardMark),
  };
}

async function refreshAutoConditionOrderJson() {
  try {
    const auto = await import("../autoCondition/autoCondition.service.js");
    await auto.resyncOrderRunAuto();
  } catch (err) {
    console.error("resync amr_order_run_auto failed:", err.message);
  }
}

export async function create(input = {}) {
  const tasks = store.read();
  const now = new Date().toISOString();
  const task = {
    id: randomUUID(),
    name: String(input.name || "").trim() || `Task ${tasks.length + 1}`,
    blocks: sanitizeBlocks(input.blocks),
    ...cardLook(input),
    createdAt: now,
    updatedAt: now,
  };
  tasks.push(task);
  store.write(tasks);
  await upsertAmrDataTask(task);
  await refreshAutoConditionOrderJson();
  return task;
}

export async function replaceAll(input = []) {
  const raw = Array.isArray(input) ? input : [];
  const now = new Date().toISOString();
  const current = store.read();
  const next = raw.map((item) => ({
    id: String(item?.id || randomUUID()),
    name: String(item?.name || "").trim() || "Order",
    blocks: sanitizeBlocks(item?.blocks),
    ...cardLook(item),
    createdAt: String(item?.createdAt || now),
    updatedAt: now,
  }));
  store.write(next);
  const keep = new Set(next.map((task) => task.id));
  for (const old of current) {
    if (!keep.has(old.id)) await deleteAmrDataTask(old);
  }
  for (const task of next) {
    await upsertAmrDataTask(task);
  }
  await refreshAutoConditionOrderJson();
  return next.map((task) => ({ ...task, blocks: sanitizeBlocks(task.blocks) }));
}

export async function update(id, input = {}) {
  const tasks = store.read();
  const index = tasks.findIndex((task) => task.id === id);
  if (index < 0) return null;

  const current = tasks[index];
  const next = {
    ...current,
    name: input.name != null ? String(input.name).trim() || current.name : current.name,
    blocks: input.blocks ? sanitizeBlocks(input.blocks) : current.blocks,
    ...cardLook(input, current),
    updatedAt: new Date().toISOString(),
  };
  tasks[index] = next;
  store.write(tasks);
  await upsertAmrDataTask(next);
  await refreshAutoConditionOrderJson();
  return next;
}

export async function remove(id) {
  const tasks = store.read();
  const current = tasks.find((task) => task.id === id);
  const next = tasks.filter((task) => task.id !== id);
  if (next.length === tasks.length) return false;
  store.write(next);
  await deleteAmrDataTask(current);
  await refreshAutoConditionOrderJson();
  return true;
}

export async function syncToDatabase() {
  const tasks = list();
  for (const task of tasks) {
    await upsertAmrDataTask(task);
  }
  await refreshAutoConditionOrderJson();
  return tasks.length;
}

export async function applyMonitorMapId(mapId) {
  const id = parseMapId(mapId, 0);
  if (!id) return 0;

  const tasks = store.read();
  let changed = 0;
  const next = tasks.map((task) => {
    const blocks = applyMapIdToBlocks(task.blocks, id);
    if (blocks === task.blocks) return task;
    changed += 1;
    return { ...task, blocks, updatedAt: new Date().toISOString() };
  });
  if (!changed) return 0;
  store.write(next);
  for (const task of next) {
    await upsertAmrDataTask(task);
  }
  await refreshAutoConditionOrderJson();
  return changed;
}
