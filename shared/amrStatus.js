const STATUS_EXACT = {
  空闲: "IDLE",
  空閒: "IDLE",
  空闲中: "IDLE",
  空閒中: "IDLE",
  空车: "IDLE",
  空車: "IDLE",
  空闲状态: "IDLE",
  待命: "STANDBY",
  待机: "STANDBY",
  待機: "STANDBY",
  运行: "RUNNING",
  运行中: "RUNNING",
  運行: "RUNNING",
  運行中: "RUNNING",
  执行中: "RUNNING",
  執行中: "RUNNING",
  执行任务: "RUNNING",
  执行任务中: "RUNNING",
  執行任務: "RUNNING",
  執行任務中: "RUNNING",
  任务中: "RUNNING",
  任務中: "RUNNING",
  工作中: "RUNNING",
  导航中: "RUNNING",
  導航中: "RUNNING",
  移动中: "RUNNING",
  移動中: "RUNNING",
  作业中: "RUNNING",
  作業中: "RUNNING",
  暂停: "PAUSED",
  暫停: "PAUSED",
  暂停中: "PAUSED",
  暫停中: "PAUSED",
  充电: "CHARGING",
  充電: "CHARGING",
  充电中: "CHARGING",
  充電中: "CHARGING",
  前往充电: "CHARGING",
  前往充電: "CHARGING",
  故障: "ERROR",
  异常: "ERROR",
  異常: "ERROR",
  错误: "ERROR",
  錯誤: "ERROR",
  告警: "ERROR",
  离线: "OFFLINE",
  離線: "OFFLINE",
  掉线: "OFFLINE",
  掉線: "OFFLINE",
  急停: "ESTOP",
  紧急停止: "ESTOP",
  緊急停止: "ESTOP",
  紧急停车: "ESTOP",
  锁定: "LOCKED",
  鎖定: "LOCKED",
  初始化: "INIT",
  不可用: "DISABLED",
  占用: "BUSY",
  避障: "AVOID",
  手动: "MANUAL",
  手動: "MANUAL",
};

const STATUS_EN = {
  idle: "IDLE",
  free: "IDLE",
  ready: "IDLE",
  standby: "STANDBY",
  running: "RUNNING",
  run: "RUNNING",
  busy: "BUSY",
  working: "RUNNING",
  executing: "RUNNING",
  moving: "RUNNING",
  navigating: "RUNNING",
  paused: "PAUSED",
  pause: "PAUSED",
  charging: "CHARGING",
  charge: "CHARGING",
  error: "ERROR",
  fault: "ERROR",
  alarm: "ERROR",
  exception: "ERROR",
  offline: "OFFLINE",
  estop: "ESTOP",
  "e-stop": "ESTOP",
  emergency: "ESTOP",
  locked: "LOCKED",
  lock: "LOCKED",
  init: "INIT",
  initializing: "INIT",
  disabled: "DISABLED",
  unavailable: "DISABLED",
  manual: "MANUAL",
  avoid: "AVOID",
};

const STATUS_CANON = new Set([
  "IDLE",
  "STANDBY",
  "RUNNING",
  "BUSY",
  "PAUSED",
  "CHARGING",
  "ERROR",
  "OFFLINE",
  "ESTOP",
  "LOCKED",
  "INIT",
  "DISABLED",
  "MANUAL",
  "AVOID",
]);

const STATUS_CONTAINS = [
  ["急停", "ESTOP"],
  ["紧急停", "ESTOP"],
  ["緊急停", "ESTOP"],
  ["故障", "ERROR"],
  ["异常", "ERROR"],
  ["異常", "ERROR"],
  ["错误", "ERROR"],
  ["錯誤", "ERROR"],
  ["离线", "OFFLINE"],
  ["離線", "OFFLINE"],
  ["掉线", "OFFLINE"],
  ["充电", "CHARGING"],
  ["充電", "CHARGING"],
  ["暂停", "PAUSED"],
  ["暫停", "PAUSED"],
  ["锁定", "LOCKED"],
  ["鎖定", "LOCKED"],
  ["避障", "AVOID"],
  ["导航", "RUNNING"],
  ["導航", "RUNNING"],
  ["执行", "RUNNING"],
  ["執行", "RUNNING"],
  ["任务", "RUNNING"],
  ["任務", "RUNNING"],
  ["运行", "RUNNING"],
  ["運行", "RUNNING"],
  ["工作", "RUNNING"],
  ["空闲", "IDLE"],
  ["空閒", "IDLE"],
  ["待命", "STANDBY"],
  ["待机", "STANDBY"],
  ["手動", "MANUAL"],
  ["手动", "MANUAL"],
];

const LOAD_EXACT = {
  空载: "EMPTY",
  空載: "EMPTY",
  无货: "EMPTY",
  無貨: "EMPTY",
  空: "EMPTY",
  满载: "FULL",
  滿載: "FULL",
  有货: "FULL",
  有貨: "FULL",
  载货: "FULL",
  載貨: "FULL",
  负载: "FULL",
  負載: "FULL",
  半载: "HALF",
  半載: "HALF",
};

const LOAD_EN = {
  empty: "EMPTY",
  none: "EMPTY",
  idle: "EMPTY",
  unload: "EMPTY",
  unloaded: "EMPTY",
  full: "FULL",
  loaded: "FULL",
  load: "FULL",
  cargo: "FULL",
  half: "HALF",
};

const LOAD_CANON = new Set(["EMPTY", "FULL", "HALF", "LOADED"]);

function compactText(value) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, "");
}

export function normalizeAmrStatus(value) {
  const compact = compactText(value);
  if (!compact) return "";
  if (STATUS_EXACT[compact]) return STATUS_EXACT[compact];
  const upper = compact.toUpperCase();
  if (STATUS_CANON.has(upper)) return upper;
  const lower = compact.toLowerCase();
  if (STATUS_EN[lower]) return STATUS_EN[lower];
  for (const [needle, mapped] of STATUS_CONTAINS) {
    if (compact.includes(needle) || lower.includes(needle.toLowerCase())) return mapped;
  }
  return compact;
}

export function normalizeLoadStatus(value) {
  const compact = compactText(value);
  if (!compact) return "";
  if (LOAD_EXACT[compact]) return LOAD_EXACT[compact];
  const upper = compact.toUpperCase();
  if (LOAD_CANON.has(upper)) return upper === "LOADED" ? "FULL" : upper;
  const lower = compact.toLowerCase();
  if (LOAD_EN[lower]) return LOAD_EN[lower];
  if (compact.includes("空载") || compact.includes("空載") || compact.includes("无货") || compact.includes("無貨")) {
    return "EMPTY";
  }
  if (compact.includes("半载") || compact.includes("半載")) return "HALF";
  if (
    compact.includes("满载") ||
    compact.includes("滿載") ||
    compact.includes("有货") ||
    compact.includes("有貨") ||
    compact.includes("载货") ||
    compact.includes("載貨")
  ) {
    return "FULL";
  }
  return upper;
}

export function pickAmrStatusField(item = {}) {
  return (
    item.statusName ??
    item.status_name ??
    item.statusDesc ??
    item.status_desc ??
    item.stateName ??
    item.state_name ??
    item.amrStatus ??
    item.status ??
    item.state ??
    item.stateId ??
    ""
  );
}
