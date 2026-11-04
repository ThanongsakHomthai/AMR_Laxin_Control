import { getPool } from "../../db/mysql.js";
import { normalizeAmrStatus, normalizeLoadStatus } from "@aitech/shared";

function asNullableNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const FAKE_LOCATION_RE =
  /^(.*)_FAKE(?:[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}|[0-9a-fA-F]{32})$/i;

function asText(value, max = 64) {
  return String(value ?? "").trim().slice(0, max);
}

function asPlaceName(value, max = 128) {
  const raw = asText(value, max);
  const fake = raw.match(FAKE_LOCATION_RE);
  return fake?.[1] ? fake[1].slice(0, max) : raw;
}

function parseStoredJson(value) {
  if (value == null || value === "") return null;
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function asJsonText(value) {
  if (value == null) return null;
  try {
    const text = JSON.stringify(value);
    return text && text !== "null" ? text : null;
  } catch {
    return null;
  }
}

export function toAmrApiRow(row) {
  if (!row) return null;
  return {
    id: asText(row.amr_id, 32),
    name: asText(row.amr_name, 64) || asText(row.amr_id, 32),
    x: asNullableNumber(row.x),
    y: asNullableNumber(row.y),
    theta: asNullableNumber(row.theta) ?? 0,
    batteryPercentile: asNullableNumber(row.battery_percentile),
    status: asText(normalizeAmrStatus(row.status), 64),
    taskChainId: asText(row.task_chain_id, 64),
    loadStatus: asText(normalizeLoadStatus(row.load_status), 32),
    positionName: asPlaceName(row.position_name || row.position, 128),
    position: asPlaceName(row.position_name || row.position, 128),
    unFinishRoute: parseStoredJson(row.un_finish_route),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export async function upsertAmrRawData(amrs = []) {
  const list = (Array.isArray(amrs) ? amrs : [])
    .map((item) => {
      const amrId = asText(item?.id ?? item?.amrId, 32);
      if (!amrId) return null;
      return {
        amrId,
        amrName: asText(item?.name ?? item?.amrName, 64) || amrId,
        x: asNullableNumber(item?.x),
        y: asNullableNumber(item?.y),
        theta: asNullableNumber(item?.theta),
        battery: asNullableNumber(item?.batteryPercentile),
        status: asText(normalizeAmrStatus(item?.status), 64),
        taskChainId: asText(item?.taskChainId, 64),
        loadStatus: asText(normalizeLoadStatus(item?.loadStatus), 32),
        positionName: asPlaceName(
          item?.positionName ||
            (typeof item?.position === "string" ? item.position : "") ||
            (typeof item?.location === "string" ? item.location : "") ||
            (typeof item?.coordinate?.location === "string" ? item.coordinate.location : ""),
          128
        ),
        unFinishRoute: asJsonText(item?.unFinishRoute),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.amrId.localeCompare(b.amrId));

  const db = await getPool();
  if (!list.length) {
    await db.query(`DELETE FROM amr_raw_data`);
    return 0;
  }

  const values = list.map((row) => [
    row.amrId,
    row.amrName,
    row.x,
    row.y,
    row.theta,
    row.battery,
    row.status,
    row.taskChainId,
    row.loadStatus,
    row.positionName,
    row.positionName,
    row.unFinishRoute,
  ]);

  const ids = list.map((row) => row.amrId);
  const placeholders = ids.map(() => "?").join(", ");
  let last = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        `INSERT INTO amr_raw_data
          (amr_id, amr_name, x, y, theta, battery_percentile, status, task_chain_id, load_status, position_name, position, un_finish_route)
         VALUES ?
         ON DUPLICATE KEY UPDATE
          amr_name = VALUES(amr_name),
          x = VALUES(x),
          y = VALUES(y),
          theta = VALUES(theta),
          battery_percentile = VALUES(battery_percentile),
          status = VALUES(status),
          task_chain_id = VALUES(task_chain_id),
          load_status = VALUES(load_status),
          position_name = VALUES(position_name),
          position = VALUES(position),
          un_finish_route = VALUES(un_finish_route),
          updated_at = CURRENT_TIMESTAMP`,
        [values]
      );
      await conn.query(`DELETE FROM amr_raw_data WHERE amr_id NOT IN (${placeholders})`, ids);
      await conn.commit();
      return list.length;
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        /* ignore rollback errors */
      }
      last = err;
      const errno = Number(err?.errno);
      const code = String(err?.code || "");
      const retryable = errno === 1213 || errno === 1205 || code === "ER_LOCK_DEADLOCK" || code === "ER_LOCK_WAIT_TIMEOUT";
      if (!retryable || attempt === 2) throw err;
    } finally {
      conn.release();
    }
  }
  throw last;
}

export async function getAmrLoadStatus(amrId) {
  const id = asText(amrId, 32);
  if (!id) return { amrId: "", loadStatus: "" };
  const db = await getPool();
  const [rows] = await db.query(
    `SELECT amr_id, load_status
     FROM amr_raw_data
     WHERE amr_id = ? OR amr_name = ?
     ORDER BY CASE WHEN amr_id = ? THEN 0 ELSE 1 END
     LIMIT 1`,
    [id, id, id]
  );
  const row = rows[0];
  if (!row) return { amrId: id, loadStatus: "" };
  return {
    amrId: asText(row.amr_id, 32) || id,
    loadStatus: asText(normalizeLoadStatus(row.load_status), 32),
    raw: asText(row.load_status, 32),
  };
}

export async function getAmrRawById(amrId) {
  const id = asText(amrId, 32);
  if (!id) return null;
  const db = await getPool();
  const [rows] = await db.query(
    `SELECT amr_id, amr_name, x, y, theta, battery_percentile, status, task_chain_id,
            load_status, position_name, position, un_finish_route, updated_at
     FROM amr_raw_data
     WHERE amr_id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] ? toAmrApiRow(rows[0]) : null;
}

export async function listAmrRawData() {
  const db = await getPool();
  const [rows] = await db.query(
    `SELECT amr_id, amr_name, x, y, theta, battery_percentile, status, task_chain_id,
            load_status, position_name, position, un_finish_route, updated_at
     FROM amr_raw_data
     ORDER BY amr_id ASC`
  );
  return {
    amrs: rows.map(toAmrApiRow).filter(Boolean),
  };
}

export async function getAmrRawDataFreshnessMs() {
  const db = await getPool();
  const [rows] = await db.query(
    `SELECT TIMESTAMPDIFF(SECOND, MAX(updated_at), NOW()) AS age_sec, COUNT(*) AS cnt
     FROM amr_raw_data`
  );
  const ageSec = Number(rows[0]?.age_sec);
  const count = Number(rows[0]?.cnt) || 0;
  return {
    count,
    ageMs: Number.isFinite(ageSec) ? ageSec * 1000 : null,
  };
}
