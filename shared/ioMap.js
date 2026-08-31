export const IO_INPUTS = [
  { id: "IN1", label: "เซ็นเซอร์ Docking" },
  { id: "IN2", label: "ของอยู่บนรถ" },
  { id: "IN3", label: "Bumper / E-Stop" },
  { id: "IN4", label: "ถึงจุดหมาย" },
  { id: "IN5", label: "ชาร์จต่ออยู่" },
  { id: "IN6", label: "ยกสูงสุด" },
  { id: "IN7", label: "ยกต่ำสุด" },
  { id: "IN8", label: "RFID อ่านได้" },
];

export const IO_OUTPUTS = [
  { id: "OUT1", label: "ลูกกลิ้ง / สายพาน" },
  { id: "OUT2", label: "ยก (Lift)" },
  { id: "OUT3", label: "หนีบ / Clamp" },
  { id: "OUT4", label: "เปิดชาร์จ" },
  { id: "OUT5", label: "ไฟวิ่ง" },
  { id: "OUT6", label: "ไฟเตือน" },
  { id: "OUT7", label: "Buzzer" },
  { id: "OUT8", label: "ปลดเบรก" },
];

export function emptyIoState() {
  return {
    deviceId: "",
    deviceName: "",
    deviceIp: "",
    side: "",
    inputs: {},
    outputs: {},
  };
}

export function catalogFromDeviceIo(data) {
  return {
    inputs: (data?.inputs || []).map((item) => ({
      id: `DI${item.index}`,
      label: String(item.name || "").trim() || `DI${item.index}`,
    })),
    outputs: (data?.outputs || []).map((item) => ({
      id: `DO${item.index}`,
      label: String(item.name || "").trim() || `DO${item.index}`,
    })),
  };
}

export function emptyMapsFromCatalog(catalog) {
  return {
    inputs: Object.fromEntries((catalog?.inputs || []).map((item) => [item.id, null])),
    outputs: Object.fromEntries((catalog?.outputs || []).map((item) => [item.id, null])),
  };
}

export function mergeIoMaps(base = {}, current = {}) {
  const out = { ...base };
  for (const key of Object.keys(out)) {
    if (isIoChosen(current[key])) out[key] = current[key];
  }
  return out;
}

export function cycleIoState(current) {
  if (current !== true && current !== false) return true;
  if (current === true) return false;
  return null;
}

export function isIoChosen(value) {
  return value === true || value === false;
}

export function pickChosenIo(map = {}) {
  return Object.fromEntries(Object.entries(map).filter(([, value]) => isIoChosen(value)));
}

function coerceIoMap(source = {}, falseIsOff) {
  const out = {};
  for (const [id, raw] of Object.entries(source)) {
    if (raw === true) out[id] = true;
    else if (raw === false) out[id] = falseIsOff ? false : null;
    else out[id] = null;
  }
  return out;
}

export function sanitizeIoState(payload = {}) {
  const side = payload.side === "outputs" ? "outputs" : payload.side === "inputs" ? "inputs" : "";
  const deviceId = String(payload.deviceId || "").trim();
  const next = {
    side,
    inputs: coerceIoMap(payload.inputs, side === "inputs"),
    outputs: coerceIoMap(payload.outputs, side === "outputs"),
  };
  if (deviceId) {
    next.deviceId = deviceId;
    next.deviceName = String(payload.deviceName || "").trim();
    next.deviceIp = String(payload.deviceIp || "").trim();
  }
  return next;
}

export function serializeIoBlock(block) {
  const payload = block?.payload || {};
  const side = payload.side === "outputs" ? "outputs" : payload.side === "inputs" ? "inputs" : "";
  const inputs = pickChosenIo(payload.inputs);
  const outputs = pickChosenIo(payload.outputs);
  const deviceId = String(payload.deviceId || "").trim();
  return {
    kind: "io",
    ...(deviceId
      ? {
          deviceId,
          deviceName: String(payload.deviceName || "").trim(),
          deviceIp: String(payload.deviceIp || "").trim(),
        }
      : {}),
    ...(side ? { side } : {}),
    ...(Object.keys(inputs).length ? { inputs } : {}),
    ...(Object.keys(outputs).length ? { outputs } : {}),
  };
}
