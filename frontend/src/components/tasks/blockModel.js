import { emptyIoState, isIoHolder, serializeIoBlock, serializeTypePayload, serializeWordLampBlock } from "@aitech/shared";
import { newId } from "@/utils/id.js";

export function createBlock(kind, extraPayload = {}) {
  const payload = {
    main: { title: "โปรแกรมหลัก" },
    task: { name: "Task ใหม่" },
    set: { name: "Set" },
    wait: { name: "Wait" },
    count: { programId: "", programName: "" },
    wordlamp: { itemId: "", name: "", value: "" },
    position: { value: "" },
    type: { code: "O0" },
    io: emptyIoState(),
  }[kind];

  const block = { id: newId(), kind, payload: { ...payload, ...extraPayload } };
  if (kind === "main" || isIoHolder(kind)) block.children = [];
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

function serializeHolder(block) {
  return {
    kind: block.kind,
    name: block.payload?.name || "",
    ios: (block.children || []).map(serializeSetWaitChild),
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

export function countBlocks(blocks) {
  return (blocks || []).reduce((sum, main) => {
    const children = main.children || [];
    return (
      sum +
      1 +
      children.reduce((inner, child) => {
        if (child.kind === "io" || child.kind === "wordlamp") return inner + 1;
        if (isIoHolder(child.kind)) return inner + 1 + (child.children?.length || 0);
        if (child.kind === "count") return inner + 1;
        return inner + 1 + (child.steps?.length || 0);
      }, 0)
    );
  }, 0);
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
  if (Array.isArray(block.steps)) {
    next.steps = block.steps.map((step) => cloneBlockWithNewIds(step)).filter(Boolean);
  }
  return next;
}
