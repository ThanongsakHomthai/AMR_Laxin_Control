import { OPERATION_CODES, getOperation } from "./operations.js";

/** Named RCS tasks shown in the Type dropdown */
export const TASK_TEMPLATES = [
  {
    id: "move",
    label: "Task 1 Move",
    chainFields: ["areaId", "amrId", "priority"],
    taskNames: ["Move"],
    defaults: {
      taskChain: { areaId: 1, amrId: 1, priority: 0 },
      tasks: [{ taskType: "O0", mapId: 32, endPointCode: "C1" }],
    },
  },
  {
    id: "move-a-to-b",
    label: "Task 2 A MoveTo B",
    chainFields: ["areaId", "amrId", "isReturn", "priority"],
    taskNames: ["A", "B"],
    defaults: {
      taskChain: { areaId: 1, amrId: 1, isReturn: 0, priority: 0 },
      tasks: [
        { taskType: "O1", mapId: 32, endPointCode: "A2" },
        { taskType: "O13", mapId: 32, endPointCode: "C1" },
      ],
    },
  },
];

export const TASK_CHAIN_FIELDS = [
  { key: "areaId", label: "พื้นที่", type: "number" },
  { key: "amrId", label: "รหัสรถ", type: "number" },
  { key: "isReturn", label: "กลับจุดเริ่ม", type: "number" },
  { key: "priority", label: "ลำดับความสำคัญ", type: "number" },
];

export const RCS_TASK_FIELDS = [
  { key: "taskType", label: "ประเภทงาน", type: "taskType" },
  { key: "mapId", label: "แผนที่", type: "number" },
  { key: "endPointCode", label: "จุดหมาย", type: "endPointCode" },
];

export function parseMapId(value, fallback = 32) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function applyMapIdToTypePayload(payload, mapId) {
  const id = parseMapId(mapId, 0);
  if (!id || !payload) return payload;
  const tasks = payload.tasks;
  if (!Array.isArray(tasks) || !tasks.length) return payload;
  if (tasks.every((task) => Number(task.mapId) === id)) return payload;
  return {
    ...payload,
    tasks: tasks.map((task) => (Number(task.mapId) === id ? task : { ...task, mapId: id })),
  };
}

function applyMapIdToBlock(block, mapId) {
  if (!block || typeof block !== "object") return block;
  if (block.kind === "main") {
    const children = block.children || [];
    let childChanged = false;
    const nextChildren = children.map((child) => {
      const updated = applyMapIdToBlock(child, mapId);
      if (updated !== child) childChanged = true;
      return updated;
    });
    return childChanged ? { ...block, children: nextChildren } : block;
  }
  if (block.kind === "task") {
    const payloadChanged = Number(block.payload?.mapId) !== mapId;
    const payload = payloadChanged ? { ...(block.payload || {}), mapId } : block.payload;
    let stepChanged = false;
    const steps = (block.steps || []).map((step) => {
      if (step?.kind !== "type") return step;
      const nextPayload = applyMapIdToTypePayload(step.payload, mapId);
      if (nextPayload === step.payload) return step;
      stepChanged = true;
      return { ...step, payload: nextPayload };
    });
    if (!payloadChanged && !stepChanged) return block;
    return { ...block, payload, steps: stepChanged ? steps : block.steps };
  }
  if (block.kind === "type") {
    const payload = applyMapIdToTypePayload(block.payload, mapId);
    if (payload === block.payload) return block;
    return { ...block, payload };
  }
  return block;
}

export function applyMapIdToBlocks(blocks, mapId) {
  const id = parseMapId(mapId, 0);
  if (!id || !Array.isArray(blocks) || !blocks.length) return blocks || [];
  let changed = false;
  const next = blocks.map((block) => {
    const updated = applyMapIdToBlock(block, id);
    if (updated !== block) changed = true;
    return updated;
  });
  return changed ? next : blocks;
}

export function getTaskTemplate(id) {
  return TASK_TEMPLATES.find((item) => item.id === id) || TASK_TEMPLATES[0];
}

export function cloneTemplateForm(template, mapId) {
  const form = structuredClone(template?.defaults || TASK_TEMPLATES[0].defaults);
  return applyMapIdToTypePayload(form, mapId) || form;
}

export function pickTaskChain(raw = {}, keys) {
  const source = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const key of keys || TASK_CHAIN_FIELDS.map((item) => item.key)) {
    if (source[key] == null || source[key] === "") continue;
    const num = Number(source[key]);
    out[key] = Number.isFinite(num) ? num : source[key];
  }
  return out;
}

export function normalizeRcsTask(raw = {}) {
  const taskType = OPERATION_CODES.includes(raw.taskType) ? raw.taskType : raw.taskType || "O0";
  const out = {
    taskType,
    endPointCode: String(raw.endPointCode ?? ""),
  };
  if (raw.mapId != null && raw.mapId !== "") {
    const mapId = Number(raw.mapId);
    if (Number.isFinite(mapId)) out.mapId = mapId;
  }
  return out;
}

export function buildTypePayload(template, form, mapId) {
  const source = form || cloneTemplateForm(template, mapId);
  const defaults = cloneTemplateForm(template, mapId);
  const tasks = defaults.tasks.map((fallback, index) =>
    normalizeRcsTask({ ...fallback, ...((source.tasks || [])[index] || {}) })
  );
  return {
    code: tasks[0]?.taskType || "O0",
    templateId: template.id,
    taskChain: pickTaskChain({ ...defaults.taskChain, ...source.taskChain }, template.chainFields),
    tasks,
  };
}

export function serializeTypePayload(payload = {}) {
  const op = getOperation(payload.code);
  const out = { kind: "type", code: payload.code || "O0", label: op?.label || "" };
  if (!payload.templateId) return out;
  const template = TASK_TEMPLATES.find((item) => item.id === payload.templateId);
  out.templateId = payload.templateId;
  out.taskChain = pickTaskChain(payload.taskChain, template?.chainFields);
  out.tasks = (payload.tasks || []).map(normalizeRcsTask);
  return out;
}
