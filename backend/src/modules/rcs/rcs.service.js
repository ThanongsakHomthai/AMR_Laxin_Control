import { getRcsConfig } from "../settings/settings.service.js";
import { logAmrBattery } from "../../db/mysql.js";
import { normalizeAmrStatus, normalizeLoadStatus, pickAmrStatusField } from "@aitech/shared";
import {
  getAmrRawDataFreshnessMs,
  listAmrRawData,
  upsertAmrRawData,
} from "./amrRawData.service.js";

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function rcsError(message, status = 502) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function parseMapId(value) {
  const mapId = Number(value);
  if (!Number.isInteger(mapId) || mapId <= 0) return 0;
  return mapId;
}

export function extractVertexCodes(payload) {
  const vertexes = listVertexes(payload);

  const codes = [];
  const seen = new Set();
  for (const item of vertexes) {
    const code = String(item?.vertexPo?.code ?? item?.code ?? "").trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }

  codes.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  return codes;
}

function listVertexes(payload) {
  if (Array.isArray(payload?.vertexes)) return payload.vertexes;
  if (Array.isArray(payload?.data?.vertexes)) return payload.data.vertexes;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

function readVertexPoint(item) {
  const po = item?.vertexPo || item?.vertex || item || {};
  const code = String(po.code ?? item?.code ?? "").trim();
  const x = Number(po.x ?? po.X ?? item?.x);
  const y = Number(po.y ?? po.Y ?? item?.y);
  const type = po.type ?? po.vertexType ?? po.pointType ?? item?.type ?? "";
  const typeName = String(po.typeName ?? po.vertexTypeName ?? po.alias ?? "").trim();
  return {
    code,
    x,
    y,
    type,
    typeName,
  };
}

function isParkPoint(point) {
  const blob = `${point.type} ${point.typeName}`.toLowerCase();
  if (/park|parking|停靠|停泊|dock/.test(blob)) return true;
  const n = Number(point.type);
  return n === 2 || n === 3;
}

export function extractMapPoints(payload) {
  const points = [];
  const seen = new Set();
  for (const item of listVertexes(payload)) {
    const point = readVertexPoint(item);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const key = point.code || `${point.x},${point.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    points.push(point);
  }
  return points;
}

export function extractParkPoints(payload) {
  const points = extractMapPoints(payload).filter((point) => point.code);
  const parks = points.filter(isParkPoint);
  return parks.length ? parks : points;
}

async function sendRcs(method, path, { timeoutMs = 8000 } = {}) {
  const rcs = await getRcsConfig();
  const url = `${rcs.baseUrl.replace(/\/$/, "")}/${String(path || "").replace(/^\//, "")}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        token: rcs.token,
        name: rcs.name,
      },
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw rcsError("RCS ตอบช้าเกินกำหนด");
    throw rcsError(`เชื่อมต่อ RCS ไม่สำเร็จ: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    throw rcsError("RCS ส่งข้อมูลที่ไม่ใช่ JSON");
  }
  if (!response.ok) {
    throw rcsError(payload?.message || payload?.errMsg || `RCS HTTP ${response.status}`);
  }
  if (payload?.state === false) {
    throw rcsError(payload.message || payload?.errMsg || "RCS state false");
  }
  if (payload?.code != null && Number(payload.code) !== 0 && payload?.state !== true) {
    throw rcsError(payload.message || `RCS code ${payload.code}`);
  }
  return payload;
}

let rcsTail = Promise.resolve();

function withRcsLock(fn) {
  const run = rcsTail.then(fn, fn);
  rcsTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function callRcs(method, path, options) {
  return withRcsLock(() => sendRcs(method, path, options));
}

let onlineAmrCached = null;

function invalidateOnlineAmr() {
  onlineAmrCached = null;
}

function sanitizeAmrId(value) {
  const id = String(value ?? "1").trim() || "1";
  if (!/^[A-Za-z0-9._-]{1,32}$/.test(id)) throw badRequest("amrId ไม่ถูกต้อง");
  return id;
}

export async function pauseAmr(amrId) {
  const id = sanitizeAmrId(amrId);
  const payload = await callRcs("POST", `amr/taskCommand/pause/${encodeURIComponent(id)}`);
  invalidateOnlineAmr();
  return { ok: true, action: "pause", amrId: id, message: payload?.message || "หยุดรถแล้ว" };
}

export async function resumeAmr(amrId) {
  const id = sanitizeAmrId(amrId);
  const payload = await callRcs("POST", `amr/taskCommand/resume/${encodeURIComponent(id)}`);
  invalidateOnlineAmr();
  return { ok: true, action: "resume", amrId: id, message: payload?.message || "ให้รถทำงานต่อแล้ว" };
}

export async function cancelCurrentTask(amrId) {
  const id = sanitizeAmrId(amrId);
  const online = await getOnlineAmr();
  const amr = (online.amrs || []).find((item) => item.id === id) || (online.amrs || [])[0];
  const taskChainId = String(amr?.taskChainId || "").trim();
  if (!taskChainId) {
    throw rcsError("ไม่พบ taskChainId จาก GET /amr/onlineAmr", 404);
  }
  const payload = await callRcs("POST", `task/cancel/${encodeURIComponent(taskChainId)}`);
  invalidateOnlineAmr();
  return {
    ok: true,
    action: "cancel",
    amrId: amr?.id || id,
    taskChainId,
    message: payload?.message || `ยกเลิกงาน ${taskChainId} แล้ว`,
  };
}

const vertexCache = new Map();
const vertexInflight = new Map();
const VERTEX_CACHE_TTL_MS = 15000;

export async function getMapVertexes(rawMapId) {
  const mapId = parseMapId(rawMapId);
  if (!mapId) throw badRequest("mapId ไม่ถูกต้อง");

  const cached = vertexCache.get(mapId);
  if (cached && Date.now() - cached.at < VERTEX_CACHE_TTL_MS) return cached.data;
  if (vertexInflight.has(mapId)) return vertexInflight.get(mapId);

  const request = withRcsLock(() => fetchMapVertexes(mapId)).finally(() => {
    vertexInflight.delete(mapId);
  });
  vertexInflight.set(mapId, request);
  return request;
}

async function fetchMapVertexes(mapId) {
  const payload = await sendRcs("GET", `map/getMapVertexes/${mapId}`);
  const data = {
    mapId,
    codes: extractVertexCodes(payload),
    parks: extractParkPoints(payload),
    points: extractMapPoints(payload),
  };
  vertexCache.set(mapId, { at: Date.now(), data });
  return data;
}

let rcsHealthInflight = null;
let rcsHealthCached = null;
const RCS_HEALTH_TTL_MS = 3500;
const RCS_HEALTH_TIMEOUT_MS = 2000;

async function rcsHostLabel() {
  try {
    const rcs = await getRcsConfig();
    return new URL(rcs.baseUrl).host;
  } catch {
    return "RCS";
  }
}

function rcsHealthStatus(online, extra = {}) {
  return {
    source: "rcs",
    online,
    status: online ? "ok" : "error",
    host: extra.host || "",
    message: extra.message || "",
    lastSeenAt: extra.lastSeenAt ?? null,
    ageMs: extra.ageMs ?? null,
    timeoutMs: RCS_HEALTH_TIMEOUT_MS,
  };
}

export async function checkReachable() {
  if (rcsHealthCached && Date.now() - rcsHealthCached.at < RCS_HEALTH_TTL_MS) {
    return rcsHealthCached.data;
  }
  if (rcsHealthInflight) return rcsHealthInflight;

  rcsHealthInflight = probeRcs()
    .then((data) => {
      rcsHealthCached = { at: Date.now(), data };
      return data;
    })
    .finally(() => {
      rcsHealthInflight = null;
    });

  return rcsHealthInflight;
}

async function probeRcs() {
  const started = Date.now();
  const host = await rcsHostLabel();
  try {
    const fresh = await isAmrRawDataFresh();
    if (fresh) {
      return rcsHealthStatus(true, {
        host,
        message: host,
        lastSeenAt: new Date().toISOString(),
        ageMs: Math.max(0, Date.now() - started),
      });
    }
    await fetchOnlineAmrFromRcs();
    return rcsHealthStatus(true, {
      host,
      message: host,
      lastSeenAt: new Date().toISOString(),
      ageMs: Math.max(0, Date.now() - started),
    });
  } catch (err) {
    return rcsHealthStatus(false, {
      host,
      message: err.message || "เชื่อมต่อ RCS ไม่สำเร็จ",
      ageMs: Math.max(0, Date.now() - started),
    });
  }
}

function asList(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.amrList)) return value.amrList;
    if (Array.isArray(value.list)) return value.list;
    if (Array.isArray(value.amrs)) return value.amrs;
    if (Array.isArray(value.records)) return value.records;
    if (Array.isArray(value.data)) return value.data;
    if (Array.isArray(value.onlineAmrList)) return value.onlineAmrList;
    const values = Object.values(value).filter((item) => item && typeof item === "object" && !Array.isArray(item));
    if (values.length && values.some((item) => item.x != null || item.y != null || item.amrId != null || item.id != null)) {
      return values;
    }
  }
  return [];
}

function readNumber(...values) {
  for (const value of values) {
    if (value == null || value === "") continue;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return NaN;
}

function toRadians(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.abs(n) > 6.3 ? (n * Math.PI) / 180 : n;
}

function poseObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

const FAKE_LOCATION_RE =
  /^(.*)_FAKE(?:[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}|[0-9a-fA-F]{32})$/i;

function sanitizePlaceName(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return "";
  const fake = raw.match(FAKE_LOCATION_RE);
  return fake?.[1] ? fake[1] : raw;
}

function namedPlace(value, depth = 0) {
  if (value == null || value === "" || depth > 3) return "";
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value === 0) return "";
    return String(value).trim();
  }
  if (typeof value === "boolean") return "";
  if (typeof value === "string") {
    const text = sanitizePlaceName(value);
    if (!text || text === "[object Object]") return "";
    return text;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = namedPlace(item, depth + 1);
      if (hit) return hit;
    }
    return "";
  }
  if (typeof value !== "object") return "";
  const poseLike =
    Number.isFinite(Number(value.x ?? value.X)) && Number.isFinite(Number(value.y ?? value.Y));
  const fields = [
    value.coordinate,
    value.pose,
    value.currentPose,
    value.amrPose,
    value.amrPosition,
    value.positionPo,
    value.pos,
    value.location,
    value.position,
    value.positionName,
    value.position_name,
    value.locationName,
    value.location_name,
    value.currentPoint,
    value.current_point,
    poseLike ? "" : value.name,
    poseLike ? "" : value.alias,
    value.vertexCode,
    value.vertex_code,
    value.pointCode,
    value.point_code,
    value.pointName,
    value.point_name,
    value.station,
    value.stationName,
    value.areaName,
    value.nodeCode,
    value.nodeName,
    value.vertexPo?.code,
    value.vertex?.code,
    typeof value.code === "string" ? value.code : "",
  ];
  for (const field of fields) {
    const hit = namedPlace(field, depth + 1);
    if (hit) return hit;
  }
  return "";
}

function firstNamedPlace(...values) {
  for (const value of values) {
    const hit = namedPlace(value);
    if (hit) return hit;
  }
  return "";
}

/** RCS GET /amr/onlineAmr.location → amr_raw_data.position_name */
function readPositionName(item) {
  return firstNamedPlace(
    item?.coordinate?.location,
    item?.coordinate,
    item?.pose,
    item?.currentPose,
    item?.amrPose,
    item?.amrPosition,
    item?.positionPo,
    item?.location,
    item?.currentLocation,
    item?.current_location,
    item?.locationName,
    item?.location_name,
    item?.positionName,
    item?.position_name,
    item?.position,
    item?.currentPoint,
    item?.current_point,
    item?.currPoint,
    item?.curPoint,
    item?.currentStation,
    item?.stationName,
    item?.station,
    item?.vertexCode,
    item?.vertex_code,
    item?.pointCode,
    item?.point_code,
    item?.pointName,
    item?.areaName,
    item?.nodeCode,
    item?.nodeName,
    typeof item?.code === "string" ? item.code : ""
  ).slice(0, 128);
}

function readPose(item) {
  const sources = [
    poseObject(item.coordinate),
    poseObject(item.pose),
    poseObject(item.position),
    poseObject(item.amrPosition),
    poseObject(item.currentPose),
    poseObject(item.amrPose),
    poseObject(item.positionPo),
    poseObject(item.location),
    poseObject(item.pos),
    item,
  ].filter(Boolean);
  for (const pose of sources) {
    const x = readNumber(pose.x, pose.X, pose.posX, pose.positionX);
    const y = readNumber(pose.y, pose.Y, pose.posY, pose.positionY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    return {
      x,
      y,
      theta: toRadians(readNumber(pose.theta, pose.yaw, pose.angle, item.theta, item.yaw, item.angle)),
    };
  }
  return null;
}

function readUnFinishRoute(item) {
  const raw = item?.unFinishRoute ?? item?.unfinishRoute ?? item?.un_finish_route ?? item?.UnFinishRoute;
  if (raw == null || raw === "") return null;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }
  if (typeof raw === "object") return raw;
  return null;
}

export function extractOnlineAmrs(payload) {
  const nested = payload?.data;
  let list = asList(nested).length ? asList(nested) : asList(payload);
  if (!list.length && nested && typeof nested === "object" && !Array.isArray(nested)) {
    list = [nested];
  }
  const amrs = [];
  const seen = new Set();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const pose = readPose(item);
    const battery = readNumber(
      item.batteryPercentile,
      item.battery_percentile,
      item.battery,
      item.soc
    );
    const id = String(item.id ?? item.amrId ?? item.robotId ?? item.vehicleId ?? "").trim();
    const name = String(item.amrName ?? item.name ?? item.vehicleName ?? id).trim() || id;
    if (!pose && !Number.isFinite(battery) && !id) continue;
    const key = id || (pose ? `${pose.x},${pose.y}` : name) || "amr";
    if (seen.has(key)) continue;
    seen.add(key);
    const chain = String(item.taskChainId ?? item.task_chain_id ?? "").trim();
    const loadStatus = normalizeLoadStatus(
      item.loadStatus ??
        item.load_status ??
        item.loadState ??
        item.load_state ??
        item.cargoStatus ??
        item.cargoState ??
        item.liftStatus ??
        item.lift_status ??
        item.jackStatus ??
        item.jackState ??
        item.goodsStatus ??
        ""
    );
    const positionName = readPositionName(item);
    amrs.push({
      id: id || key,
      name: name || key,
      x: pose?.x,
      y: pose?.y,
      theta: pose?.theta ?? 0,
      batteryPercentile: Number.isFinite(battery) ? battery : null,
      status: normalizeAmrStatus(pickAmrStatusField(item)),
      taskChainId: !chain || chain === "0" || chain === "null" ? "" : chain,
      loadStatus,
      positionName,
      unFinishRoute: readUnFinishRoute(item),
    });
  }
  return amrs;
}

let onlineAmrInflight = null;
const ONLINE_AMR_TTL_MS = 400;
const RAW_DATA_STALE_MS = 5000;
let amrRawPollerStarted = false;
let amrRawPollerTimer = null;
let amrRawPollerInflight = null;

/** Live RCS fetch (used by poller / health). Prefer getOnlineAmr() for app reads. */
export async function fetchOnlineAmrFromRcs() {
  if (onlineAmrCached && Date.now() - onlineAmrCached.at < ONLINE_AMR_TTL_MS) {
    return onlineAmrCached.data;
  }
  if (onlineAmrInflight) return onlineAmrInflight;

  onlineAmrInflight = withRcsLock(fetchOnlineAmr)
    .then((data) => {
      onlineAmrCached = { at: Date.now(), data };
      return data;
    })
    .finally(() => {
      onlineAmrInflight = null;
    });
  return onlineAmrInflight;
}

function storedAmrHasPosition(item) {
  return Number.isFinite(Number(item?.x)) && Number.isFinite(Number(item?.y));
}

const RAW_READ_MAX_AGE_MS = 1500;

async function storedSnapshotIsCurrent() {
  const fresh = await getAmrRawDataFreshnessMs();
  if (!fresh.count || fresh.ageMs == null) return false;
  return fresh.ageMs <= RAW_READ_MAX_AGE_MS;
}

async function rememberOnlineAmr(amrs) {
  try {
    await upsertAmrRawData(amrs);
    return true;
  } catch (err) {
    console.warn("amr_raw_data store failed:", err.message);
    return false;
  }
}

export async function getOnlineAmr() {
  let stored = null;
  try {
    if (await storedSnapshotIsCurrent()) {
      stored = await listAmrRawData();
      const amrs = Array.isArray(stored?.amrs) ? stored.amrs : [];
      if (amrs.some(storedAmrHasPosition)) return stored;
    }
  } catch (err) {
    console.warn("amr_raw_data read failed, fallback RCS:", err.message);
  }
  try {
    const live = await fetchOnlineAmrFromRcs();
    const amrs = Array.isArray(live?.amrs) ? live.amrs : [];
    const saved = await rememberOnlineAmr(amrs);
    if (saved && amrs.some(storedAmrHasPosition)) {
      try {
        const next = await listAmrRawData();
        if (Array.isArray(next?.amrs) && next.amrs.some(storedAmrHasPosition)) return next;
      } catch (err) {
        console.warn("amr_raw_data reread failed:", err.message);
      }
    }
    return live;
  } catch (err) {
    if (!stored) {
      try {
        stored = await listAmrRawData();
      } catch {
        /* keep the RCS error */
      }
    }
    if (Array.isArray(stored?.amrs) && stored.amrs.length) return stored;
    throw err;
  }
}

async function fetchOnlineAmr() {
  const payload = await sendRcs("GET", "amr/onlineAmr", { timeoutMs: 4000 });
  const amrs = extractOnlineAmrs(payload);
  logAmrBattery(amrs).catch((err) => {
    console.error("battery log:", err.message);
  });
  return { amrs };
}

export async function pollAndStoreOnlineAmr() {
  if (amrRawPollerInflight) return amrRawPollerInflight;
  amrRawPollerInflight = (async () => {
    const data = await fetchOnlineAmrFromRcs();
    const count = await upsertAmrRawData(data?.amrs || []);
    return { count, amrs: data?.amrs || [] };
  })().finally(() => {
    amrRawPollerInflight = null;
  });
  return amrRawPollerInflight;
}

export function startAmrRawDataPoller(intervalMs = 1000) {
  if (amrRawPollerStarted) return;
  amrRawPollerStarted = true;
  const tick = () => {
    pollAndStoreOnlineAmr().catch((err) => {
      console.warn("amr_raw_data poll:", err.message);
    });
  };
  tick();
  amrRawPollerTimer = setInterval(tick, Math.max(500, Number(intervalMs) || 1000));
  if (typeof amrRawPollerTimer.unref === "function") amrRawPollerTimer.unref();
  console.log(`amr_raw_data poller every ${Math.max(500, Number(intervalMs) || 1000)}ms`);
}

export async function isAmrRawDataFresh(maxAgeMs = RAW_DATA_STALE_MS) {
  try {
    const fresh = await getAmrRawDataFreshnessMs();
    if (!fresh.count) return false;
    if (fresh.ageMs == null) return false;
    return fresh.ageMs <= maxAgeMs;
  } catch {
    return false;
  }
}

