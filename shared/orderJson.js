import { pickTaskChain, serializeTypePayload } from "./taskTemplates.js";
import { serializeIoBlock } from "./ioMap.js";

function serializeIo(block) {
  return serializeIoBlock(block);
}

export function serializeWordLampBlock(block) {
  const payload = block?.payload || {};
  return {
    kind: "wordlamp",
    itemId: String(payload.itemId || payload.item_id || "").trim(),
    name: String(payload.name || "").trim(),
    value: String(payload.value ?? "").trim(),
  };
}

function serializeSetWaitChild(block) {
  if (block?.kind === "wordlamp") return serializeWordLampBlock(block);
  return serializeIo(block);
}

function serializeStep(block) {
  if (block.kind === "position") return { kind: "position", value: block.payload?.value || "" };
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

function serializeSequenceItem(child) {
  if (child.kind === "io") return serializeIo(child);
  if (child.kind === "wordlamp") return serializeWordLamp(child);
  if (child.kind === "set" || child.kind === "wait") return serializeHolder(child);
  if (child.kind === "count") {
    return {
      kind: "count",
      programId: child.payload?.programId || "",
      programName: child.payload?.programName || "",
    };
  }
  return serializeTask(child);
}

export function toRcsTask(item) {
  const task = {
    taskType: item.type?.code || "O0",
    endPointCode: item.position?.value || "",
  };
  if (item.mapId != null && item.mapId !== "") task.mapId = Number(item.mapId);
  return task;
}

export function toRcsView(main, sequence) {
  const tasks = [];
  let taskChain = pickTaskChain(main?.payload?.taskChain);

  for (const item of sequence || []) {
    if (item.kind !== "task") continue;
    if (!item.type?.tasks?.length) continue;
    if (!Object.keys(taskChain).length) {
      taskChain = pickTaskChain(item.type.taskChain);
    }
    for (const step of item.type.tasks) {
      const next = { taskType: step.taskType || "O0", endPointCode: step.endPointCode || "" };
      if (step.mapId != null && step.mapId !== "") next.mapId = Number(step.mapId);
      tasks.push(next);
    }
  }

  return {
    ...(Object.keys(taskChain).length ? { taskChain } : {}),
    ...(tasks.length ? { tasks } : {}),
  };
}

function pad(n) {
  return String(n).padStart(2, "0");
}

/** order_id = TaskName_YYYYMMDD_HHmmss */
export function makeOrderId(taskName, at = new Date()) {
  const safeName =
    String(taskName || "Order")
      .trim()
      .replace(/\s+/g, "_")
      .replace(/[^\w\-ก-๙]+/g, "")
      .slice(0, 80) || "Order";
  const stamp =
    `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}` +
    `_${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
  return `${safeName}_${stamp}`;
}

/** Task-card JSON keyed by card name */
export function buildTaskCardJson(task) {
  const built = buildOrderJson(task, task?.id || null);
  return {
    name: task?.name || "",
    taskId: task?.id || null,
    main: built.main,
    savedAt: built.savedAt,
  };
}

/** Build order payload JSON */
export function buildOrderJson(task, orderId) {
  const resolvedOrderId = orderId || task?.id || null;
  const mains = (task?.blocks || []).filter((block) => block.kind === "main");
  if (!mains.length) {
    return {
      orderId: resolvedOrderId,
      orderName: task?.name || "",
      taskId: task?.id || null,
      main: null,
      savedAt: new Date().toISOString(),
    };
  }

  const main = mains[0];
  const sequence = (main.children || []).map(serializeSequenceItem);

  return {
    orderId: resolvedOrderId,
    orderName: task?.name || "",
    taskId: task?.id || null,
    main: {
      title: main.payload?.title || "",
      sequence,
    },
    savedAt: new Date().toISOString(),
  };
}
