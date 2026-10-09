import { emptyIoState, isIoHolder, serializeIoBlock, serializeTypePayload, serializeWordLampBlock } from "@aitech/shared";
import { newId } from "@/utils/id.js";

export function createBlock(kind, extraPayload = {}) {
  const payload = {
    main: { title: "โปรแกรมหลัก" },
    task: { name: "Task ใหม่" },
    set: { name: "Set" },
    wait: { name: "Wait" },
    condition: { op: "OR" },
    count: { programId: "", programName: "" },
    wordlamp: { itemId: "", name: "", value: "" },
    position: { value: "" },
    type: { code: "O0" },
    io: emptyIoState(),
  }[kind];

  const block = { id: newId(), kind, payload: { ...payload, ...extraPayload } };
  if (kind === "main" || isIoHolder(kind)) block.children = [];
  if (kind === "wait") block.conditions = [];
  if (kind === "condition") block.wait = null;
  if (kind === "task") block.steps = [];
  return block;
}

function serializeIo(block) {
  return serializeIoBlock(block);
}

function serializeSetWaitChild(block) {
  if (block?.kind === "wordlamp") return serializeWordLampBlock(block);
  return serializeIo(block);
}

function serializeStep(block) {
  if (block.kind === "position") return { kind: "position", value: block.payload.value || "" };
  if (block.kind === "type") return serializeTypePayload(block.payload);
  return null;
}

function serializeTask(task) {
  const type = (task.steps || []).find((step) => step.kind === "type");
  const position = (task.steps || []).find((step) => step.kind === "position");
  const mapId = task.payload?.mapId;
  return {
    kind: "task",
    name: task.payload?.name || "",
    type: type ? serializeStep(type) : null,
    position: position ? serializeStep(position) : null,
    ...(mapId != null && mapId !== "" ? { mapId: Number(mapId) } : {}),
  };
}

function serializeCondition(block) {
  return {
    kind: "condition",
    op: "OR",
    wait: block.wait ? serializeHolder(block.wait) : null,
  };
}

function serializeHolder(block) {
  const children = block.children || [];
  const flow = children.filter((child) => child.kind !== "io" && child.kind !== "wordlamp");
  return {
    kind: block.kind,
    name: block.payload?.name || "",
    ios: children.filter((child) => child.kind === "io" || child.kind === "wordlamp").map(serializeSetWaitChild),
    ...(flow.length ? { flow: flow.map(serializeSequenceItem) } : {}),
    ...(block.kind === "wait" && (block.conditions || []).length
      ? { conditions: block.conditions.map(serializeCondition) }
      : {}),
  };
}

function serializeCount(block) {
  return {
    kind: "count",
    programId: block.payload?.programId || "",
    programName: block.payload?.programName || "",
  };
}

function serializeSequenceItem(child) {
  if (child.kind === "io") return serializeIo(child);
  if (child.kind === "wordlamp") return serializeWordLampBlock(child);
  if (isIoHolder(child.kind)) return serializeHolder(child);
  if (child.kind === "count") return serializeCount(child);
  return serializeTask(child);
}

/** Preserve placement order of Task / IO under Main */
export function toGroupedJson(blocks) {
  const mains = (blocks || []).filter((block) => block.kind === "main");
  if (!mains.length) return { main: null };

  const main = mains[0];
  const sequence = (main.children || []).map(serializeSequenceItem);
  return {
    main: {
      title: main.payload?.title || "",
      sequence,
    },
  };
}

function countNode(node) {
  if (!node) return 0;
  let total = 1;
  for (const child of node.children || []) total += countNode(child);
  for (const step of node.steps || []) total += 1;
  for (const condition of node.conditions || []) {
    total += 1 + (condition.wait ? countNode(condition.wait) : 0);
  }
  return total;
}

export function countBlocks(blocks) {
  return (blocks || []).reduce((sum, main) => sum + countNode(main), 0);
}

export function taskHasKind(task, kind) {
  return (task.steps || []).some((step) => step.kind === kind);
}

export function insertBefore(list, item, beforeId) {
  const copy = [...list];
  if (!beforeId) {
    copy.push(item);
    return copy;
  }
  const index = copy.findIndex((entry) => entry.id === beforeId);
  if (index < 0) {
    copy.push(item);
    return copy;
  }
  copy.splice(index, 0, item);
  return copy;
}

/** Deep-clone a block tree with fresh ids (for copy/paste). */
export function cloneBlockWithNewIds(block) {
  if (!block || typeof block !== "object") return null;
  const next = {
    ...structuredClone(block),
    id: newId(),
  };
  if (Array.isArray(block.children)) {
    next.children = block.children.map((child) => cloneBlockWithNewIds(child)).filter(Boolean);
  }
  if (Array.isArray(block.conditions)) {
    next.conditions = block.conditions.map((child) => cloneBlockWithNewIds(child)).filter(Boolean);
  }
  if (block.wait) next.wait = cloneBlockWithNewIds(block.wait);
  if (Array.isArray(block.steps)) {
    next.steps = block.steps.map((step) => cloneBlockWithNewIds(step)).filter(Boolean);
  }
  return next;
}
