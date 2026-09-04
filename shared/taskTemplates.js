import { OPERATION_CODES, getOperation } from "./operations.js";

/** Named RCS tasks shown in the Type dropdown */
export const TASK_TEMPLATES = [
  {
    id: "move",
    label: "Task 1 Move",
    chainFields: ["areaId", "amrId"],
    taskNames: ["Move"],
    defaults: {
      taskChain: { areaId: 1, amrId: 1 },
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

export function getTaskTemplate(id) {
  return TASK_TEMPLATES.find((item) => item.id === id) || TASK_TEMPLATES[0];
}

export function cloneTemplateForm(template) {
  return structuredClone(template?.defaults || TASK_TEMPLATES[0].defaults);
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

export function buildTypePayload(template, form) {
  const source = form || cloneTemplateForm(template);
  const defaults = cloneTemplateForm(template);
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
