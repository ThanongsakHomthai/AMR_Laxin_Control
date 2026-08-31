import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { BLOCK_KINDS, OPERATION_CODES, pickTaskChain, TASK_TEMPLATES, buildTypePayload, isIoHolder, sanitizeIoState } from "@marco/shared";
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
  if (kind === "position") return { value: String(payload.value || "") };
  if (kind === "type") {
    const template = TASK_TEMPLATES.find((item) => item.id === payload.templateId);
    if (template) return buildTypePayload(template, payload);
    const code = OPERATION_CODES.includes(payload.code) ? payload.code : "O0";
    return { code };
  }
  if (kind === "io") return sanitizeIoState(payload);
  return {};
}

function sanitizeIo(block) {
  return {
    id: block?.id || randomUUID(),
    kind: "io",
    payload: sanitizePayload("io", block?.payload),
  };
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

function sanitizeHolder(block) {
  const kind = isIoHolder(block?.kind) ? block.kind : null;
  if (!kind) return null;
  const nested = Array.isArray(block.children)
    ? block.children
    : Array.isArray(block.ios)
      ? block.ios
      : [];
  return {
    id: block?.id || randomUUID(),
    kind,
    payload: sanitizePayload(kind, block?.payload),
    children: nested.map(sanitizeIo).filter(Boolean),
  };
}

function sanitizeChild(block) {
  if (block?.kind === "io") return sanitizeIo(block);
  if (block?.kind === "task") return sanitizeTask(block);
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

export function create(input = {}) {
  const tasks = store.read();
  const now = new Date().toISOString();
  const task = {
    id: randomUUID(),
    name: String(input.name || "").trim() || `Task ${tasks.length + 1}`,
    blocks: sanitizeBlocks(input.blocks),
    createdAt: now,
    updatedAt: now,
  };
  tasks.push(task);
  store.write(tasks);
  return task;
}

export function update(id, input = {}) {
  const tasks = store.read();
  const index = tasks.findIndex((task) => task.id === id);
  if (index < 0) return null;

  const current = tasks[index];
  const next = {
    ...current,
    name: input.name != null ? String(input.name).trim() || current.name : current.name,
    blocks: input.blocks ? sanitizeBlocks(input.blocks) : current.blocks,
    updatedAt: new Date().toISOString(),
  };
  tasks[index] = next;
  store.write(tasks);
  return next;
}

export function remove(id) {
  const tasks = store.read();
  const next = tasks.filter((task) => task.id !== id);
  if (next.length === tasks.length) return false;
  store.write(next);
  return true;
}
