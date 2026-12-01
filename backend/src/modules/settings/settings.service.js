import { env } from "../../config/env.js";
import { getPool } from "../../db/mysql.js";
import { createSingleFlight } from "../../store/asyncGate.js";

export const SETTING_DEFS = [
  {
    key: "rcs_base_url",
    value: "http://host.docker.internal:4333/api",
    label: "RCS URL",
    hint: "บน Ubuntu ใช้ http://host.docker.internal:4333/api (ไม่พึ่ง IP แลน) — อย่าใช้ 127.0.0.1",
    group_name: "RCS / AMR",
    value_type: "url",
    sort_order: 10,
  },
  {
    key: "rcs_token",
    value: "admin123",
    label: "RCS token",
    hint: "header token ที่ RCS กำหนด",
    group_name: "RCS / AMR",
    value_type: "password",
    sort_order: 20,
  },
  {
    key: "rcs_name",
    value: "lx-script",
    label: "RCS name",
    hint: "header name ที่ RCS กำหนด",
    group_name: "RCS / AMR",
    value_type: "string",
    sort_order: 30,
  },
  {
    key: "monitor_map_id",
    value: "32",
    label: "Map ID",
    hint: "รหัสแผนที่ที่ใช้บน Monitor จุดจอด และช่องแผนที่ของ node Type",
    group_name: "Monitor",
    value_type: "number",
    sort_order: 40,
  },
  {
    key: "heartbeat_timeout_ms",
    value: "8000",
    label: "Heartbeat timeout (ms)",
    hint: "ชิป AMR / IoT ถือว่าออฟไลน์เมื่อไม่ส่งนานเกินนี้",
    group_name: "ระบบ",
    value_type: "number",
    sort_order: 50,
  },
  {
    key: "site_title",
    value: "aitech",
    label: "ชื่อเว็บหลัก",
    hint: "ข้อความที่แสดงที่ header-title (สูงสุด 32 ตัวอักษร)",
    group_name: "เว็บ",
    value_type: "string",
    sort_order: 55,
  },
  {
    key: "cors_origins",
    value: "http://localhost:5173,http://127.0.0.1:5173",
    hint: "คั่นด้วยจุลภาค — ใส่ * เพื่ออนุญาตทุก origin หรือเพิ่ม http://IP:8081 เมื่อเข้าจากเครื่องอื่น",
    label: "CORS origins",
    group_name: "เว็บ",
    value_type: "text",
    sort_order: 60,
  },
  {
    key: "demo_user",
    value: "admin",
    label: "ชื่อผู้ใช้ admin",
    hint: "บัญชีนี้เห็นทุกเมนู · เข้าด้วย user เพื่อดูเฉพาะ Monitor",
    group_name: "บัญชี",
    value_type: "string",
    sort_order: 70,
  },
  {
    key: "demo_password",
    value: "aitech",
    label: "รหัสผ่านเข้าสู่ระบบ",
    hint: "เก็บในระบบ ไม่ได้อยู่ใน .env",
    group_name: "บัญชี",
    value_type: "password",
    sort_order: 80,
  },
  {
    key: "jwt_expires_in",
    value: "12h",
    label: "อายุ token",
    hint: "เช่น 12h หรือ 7d",
    group_name: "บัญชี",
    value_type: "string",
    sort_order: 90,
  },
];

const DEF_BY_KEY = new Map(SETTING_DEFS.map((item) => [item.key, item]));

const OTHER_ROW_ID = 1;
const DEFAULT_OTHER = { charger_min: 0, charger_max: 100 };

let settingsCache = null;
let corsOrigins = ["http://localhost:5173", "http://127.0.0.1:5173"];

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function applyCorsCache(map) {
  const raw = String(map.cors_origins || "")
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  corsOrigins = raw.length ? raw : ["http://localhost:5173", "http://127.0.0.1:5173"];
}

export function getCorsOriginsSync() {
  return corsOrigins;
}

function isLocalDevOrigin(origin) {
  try {
    const url = new URL(origin);
    return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  } catch {
    return false;
  }
}

export function corsOriginAllowed(origin) {
  if (!origin) return true;
  if (isLocalDevOrigin(origin)) return true;
  const allowed = getCorsOriginsSync();
  return allowed.includes("*") || allowed.includes(origin);
}

async function ensureSettingRows(db) {
  for (const item of SETTING_DEFS) {
    await db.query(
      `INSERT IGNORE INTO amr_settings (setting_key, setting_value, label, hint, group_name, value_type, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [item.key, item.value, item.label, item.hint, item.group_name, item.value_type, item.sort_order]
    );
  }
  await db.query(
    `UPDATE amr_settings
     SET setting_value = 'aitech'
     WHERE setting_key = 'site_title' AND setting_value IN ('MARCO', 'marco')`
  );
  await db.query(
    `UPDATE amr_settings
     SET setting_value = 'aitech'
     WHERE setting_key = 'demo_password' AND setting_value = 'marco'`
  );
  await db.query(
    `UPDATE amr_settings
     SET label = ?, hint = ?
     WHERE setting_key = 'demo_user'`,
    ["ชื่อผู้ใช้ admin", "บัญชีนี้เห็นทุกเมนู · เข้าด้วย user เพื่อดูเฉพาะ Monitor"]
  );
  // Migrate known-bad RCS URL defaults so new/updated installs do not depend on LAN IP.
  const rcsDef = SETTING_DEFS.find((item) => item.key === "rcs_base_url");
  if (rcsDef) {
    await db.query(
      `UPDATE amr_settings
       SET label = ?, hint = ?
       WHERE setting_key = 'rcs_base_url'`,
      [rcsDef.label, rcsDef.hint]
    );
    await db.query(
      `UPDATE amr_settings
       SET setting_value = ?
       WHERE setting_key = 'rcs_base_url'
         AND (
           setting_value = ''
           OR setting_value LIKE '%127.0.0.1%'
           OR setting_value LIKE '%172.29.28.201%'
         )`,
      [rcsDef.value]
    );
  }
}

function rowsToMap(rows) {
  const map = {};
  for (const def of SETTING_DEFS) map[def.key] = def.value;
  for (const row of rows || []) {
    const key = String(row.setting_key || "").trim();
    if (!DEF_BY_KEY.has(key)) continue;
    map[key] = String(row.setting_value ?? "");
  }
  return map;
}

let settingsEpoch = 0;
const loadSettingsOnce = createSingleFlight();

async function loadAppSettings(epoch) {
  const db = await getPool();
  await ensureSettingRows(db);
  const [rows] = await db.query(
    `SELECT setting_key, setting_value FROM amr_settings ORDER BY sort_order ASC, setting_key ASC`
  );
  if (epoch !== settingsEpoch) return null;
  const map = rowsToMap(rows);
  applyCorsCache(map);
  settingsCache = { at: Date.now(), map };
  return map;
}

export async function getAppSettingsMap() {
  if (settingsCache && Date.now() - settingsCache.at < 2000) return settingsCache.map;
  const epoch = settingsEpoch;
  const map = await loadSettingsOnce(() => loadAppSettings(epoch));
  if (map && epoch === settingsEpoch) return map;
  return getAppSettingsMap();
}

export function invalidateSettingsCache() {
  settingsCache = null;
  settingsEpoch += 1;
}

export async function getSetting(key, fallback = "") {
  const map = await getAppSettingsMap();
  const value = map[key];
  return value == null || value === "" ? fallback : value;
}

export async function getNumberSetting(key, fallback = 0) {
  const n = Number(await getSetting(key, fallback));
  return Number.isFinite(n) ? n : fallback;
}

export async function getRcsConfig() {
  const map = await getAppSettingsMap();
  return {
    baseUrl: String(map.rcs_base_url || "http://host.docker.internal:4333/api").replace(/\/$/, ""),
    token: String(map.rcs_token || "admin123"),
    name: String(map.rcs_name || "lx-script"),
  };
}

export async function getMonitorMapId() {
  const mapId = Math.round(await getNumberSetting("monitor_map_id", 32));
  return mapId > 0 ? mapId : 32;
}

export async function listPublicSettings() {
  const map = await getAppSettingsMap();
  const title = String(map.site_title || "aitech").trim().slice(0, 32) || "aitech";
  return { site_title: title, monitor_map_id: await getMonitorMapId() };
}

function toChargerNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : fallback;
}

export async function getSettingOther() {
  const db = await getPool();
  await db.query(`INSERT IGNORE INTO amr_setting_other (id, charger_min, charger_max) VALUES (?, ?, ?)`, [
    OTHER_ROW_ID,
    DEFAULT_OTHER.charger_min,
    DEFAULT_OTHER.charger_max,
  ]);
  const [rows] = await db.query(
    `SELECT charger_min, charger_max FROM amr_setting_other WHERE id = ? LIMIT 1`,
    [OTHER_ROW_ID]
  );
  const row = rows?.[0] || {};
  return {
    charger_min: toChargerNumber(row.charger_min, DEFAULT_OTHER.charger_min),
    charger_max: toChargerNumber(row.charger_max, DEFAULT_OTHER.charger_max),
  };
}

function sanitizeSettingOther(input = {}) {
  const charger_min = Number(input.charger_min);
  const charger_max = Number(input.charger_max);
  if (!Number.isFinite(charger_min)) throw badRequest("Charger min ต้องเป็นตัวเลข");
  if (!Number.isFinite(charger_max)) throw badRequest("Charger max ต้องเป็นตัวเลข");
  if (charger_min < 0 || charger_min > 100) throw badRequest("Charger min ต้องอยู่ระหว่าง 0–100");
  if (charger_max < 0 || charger_max > 100) throw badRequest("Charger max ต้องอยู่ระหว่าง 0–100");
  if (charger_min >= charger_max) throw badRequest("Charger min ต้องน้อยกว่า charger max");
  return {
    charger_min: Math.round(charger_min * 100) / 100,
    charger_max: Math.round(charger_max * 100) / 100,
  };
}

async function saveSettingOther(input = {}) {
  const next = sanitizeSettingOther(input);
  const db = await getPool();
  await db.query(`INSERT IGNORE INTO amr_setting_other (id, charger_min, charger_max) VALUES (?, ?, ?)`, [
    OTHER_ROW_ID,
    DEFAULT_OTHER.charger_min,
    DEFAULT_OTHER.charger_max,
  ]);
  await db.query(`UPDATE amr_setting_other SET charger_min = ?, charger_max = ? WHERE id = ?`, [
    next.charger_min,
    next.charger_max,
    OTHER_ROW_ID,
  ]);
  return next;
}

function sanitizeValue(def, raw) {
  const value = String(raw ?? "").trim();
  if (def.value_type === "url") {
    let url;
    try {
      url = new URL(value);
    } catch {
      throw badRequest(`${def.label} ต้องเป็น URL ที่ถูกต้อง`);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw badRequest(`${def.label} ต้องขึ้นต้นด้วย http หรือ https`);
    }
    return value.replace(/\/$/, "");
  }
  if (def.value_type === "number") {
    const n = Number(value);
    if (!Number.isFinite(n)) throw badRequest(`${def.label} ต้องเป็นตัวเลข`);
    if (def.key === "monitor_map_id" && (!Number.isInteger(n) || n <= 0)) {
      throw badRequest("Map ID ต้องเป็นจำนวนเต็มที่มากกว่า 0");
    }
    if (def.key === "heartbeat_timeout_ms" && (n < 1000 || n > 120000)) {
      throw badRequest("Heartbeat timeout ต้องอยู่ระหว่าง 1000–120000 ms");
    }
    return String(Math.round(n));
  }
  if (def.key === "cors_origins") {
    const parts = value
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!parts.length) throw badRequest("กรอก CORS origins อย่างน้อยหนึ่งค่า");
    for (const origin of parts) {
      if (origin === "*") continue;
      try {
        new URL(origin);
      } catch {
        throw badRequest(`CORS origin ไม่ถูกต้อง: ${origin}`);
      }
    }
    return parts.join(",");
  }
  if (def.key === "site_title") {
    if (!value) throw badRequest("กรอกชื่อเว็บหลัก");
    return value.slice(0, 32);
  }
  if (!value) throw badRequest(`กรอก ${def.label}`);
  return value;
}

export async function listSettings() {
  const map = await getAppSettingsMap();
  return {
    items: SETTING_DEFS.map((def) => ({
      ...def,
      value: map[def.key] ?? def.value,
    })),
    locked: [
      { key: "PORT", label: "พอร์ต API", value: String(env.port)},
      { key: "DB_HOST", label: "Database host", value: env.db.host},
      { key: "DB_PORT", label: "Database port", value: String(env.db.port)},
      { key: "DB_USER", label: "Database user", value: env.db.user},
      { key: "DB_NAME", label: "Database name", value: env.db.database},
      { key: "DB_PASSWORD", label: "Database password", value: "••••••"},
      { key: "JWT_SECRET", label: "JWT secret", value: "••••••"},
    ],
    other: await getSettingOther(),
  };
}

export async function saveSettings(input = {}) {
  const incoming = Array.isArray(input.items) ? input.items : [];
  const next = {};
  for (const item of incoming) {
    const key = String(item?.key || "").trim();
    const def = DEF_BY_KEY.get(key);
    if (!def) continue;
    next[key] = sanitizeValue(def, item.value);
  }
  for (const def of SETTING_DEFS) {
    if (next[def.key] == null) throw badRequest(`ขาดค่า ${def.label}`);
  }

  const previousMapId = await getMonitorMapId();
  const db = await getPool();
  await ensureSettingRows(db);
  for (const def of SETTING_DEFS) {
    await db.query(
      `UPDATE amr_settings
       SET setting_value = ?, label = ?, hint = ?, group_name = ?, value_type = ?, sort_order = ?
       WHERE setting_key = ?`,
      [next[def.key], def.label, def.hint, def.group_name, def.value_type, def.sort_order, def.key]
    );
  }
  if (input.other != null) {
    await saveSettingOther(input.other);
  }
  invalidateSettingsCache();
  await getAppSettingsMap();
  const nextMapId = Math.round(Number(next.monitor_map_id) || 0);
  if (nextMapId > 0 && nextMapId !== previousMapId) {
    try {
      const tasksService = await import("../tasks/tasks.service.js");
      await tasksService.applyMonitorMapId(nextMapId);
    } catch (err) {
      console.error("applyMonitorMapId failed:", err.message);
    }
  }
  return listSettings();
}
