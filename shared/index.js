export { OPERATION_TYPES, OPERATION_CODES, getOperation } from "./operations.js";
export { IO_INPUTS, IO_OUTPUTS, emptyIoState, catalogFromDeviceIo, emptyMapsFromCatalog, mergeIoMaps, cycleIoState, isIoChosen, sanitizeIoState, serializeIoBlock } from "./ioMap.js";
export { buildOrderJson, buildTaskCardJson, makeOrderId, toRcsView } from "./orderJson.js";
export {
  TASK_TEMPLATES,
  TASK_CHAIN_FIELDS,
  RCS_TASK_FIELDS,
  getTaskTemplate,
  cloneTemplateForm,
  pickTaskChain,
  normalizeRcsTask,
  buildTypePayload,
  serializeTypePayload,
} from "./taskTemplates.js";

/** Toolbox: Main → Task / Set / Wait / Count · Task → Type · Set/Wait → IO */
export const BLOCK_KINDS = [
  { kind: "main", label: "Main", hint: "หัวข้อโปรแกรม — รับ Task, Set, Wait และ Count", group: "root" },
  { kind: "task", label: "Task", hint: "ชุดงาน — ต่อ Main · Type ละ 1 · ลากสลับลำดับได้", group: "under-main" },
  { kind: "type", label: "Type", hint: "เลือก Task แล้วกรอกฟิลด์ — ต่อ Task (สูงสุด 1)", group: "under-task" },
  { kind: "set", label: "Set", hint: "ต่อ Main เท่านั้น · รับได้เฉพาะ IOT IO", group: "under-main" },
  { kind: "wait", label: "Wait", hint: "ต่อ Main เท่านั้น · รับได้เฉพาะ IOT IO", group: "under-main" },
  { kind: "count", label: "Count", hint: "ต่อ Main · เลือก name ของ numeric ที่ตั้งเป็น programs", group: "under-main" },
  { kind: "io", label: "IOT IO", hint: "เลือกอุปกรณ์แล้วเลือก INPUT / OUTPUT", group: "under-io-holder" },
];

export const UNDER_MAIN_KINDS = ["task", "set", "wait", "count"];
export const UNDER_TASK_KINDS = ["type"];
export const UNDER_SET_WAIT_KINDS = ["io"];
export const IO_HOLDER_KINDS = ["set", "wait"];

export function isIoHolder(kind) {
  return IO_HOLDER_KINDS.includes(kind);
}

export function canAttach(parentKind, childKind) {
  if (parentKind === "root") return childKind === "main";
  if (parentKind === "main") return UNDER_MAIN_KINDS.includes(childKind);
  if (parentKind === "task") return UNDER_TASK_KINDS.includes(childKind);
  if (isIoHolder(parentKind)) return UNDER_SET_WAIT_KINDS.includes(childKind);
  return false;
}
