import { buildOrderJson, makeOrderId } from "@aitech/shared";
import { ensureRunRow, getPool, tableExists } from "../../db/mysql.js";
import { createGate } from "../../store/asyncGate.js";
import * as tasksService from "../tasks/tasks.service.js";

function isRetryableLock(err) {
  const errno = Number(err?.errno);
  const code = String(err?.code || "");
  return errno === 1213 || errno === 1205 || code === "ER_LOCK_DEADLOCK" || code === "ER_LOCK_WAIT_TIMEOUT";
}

async function retryLock(fn) {
  try {
    return await fn();
  } catch (err) {
    if (!isRetryableLock(err)) throw err;
    return fn();
  }
}

const STATUS_RUNNING = "3";
const STATUS_CANCELLED = "1";
const HISTORY_ORDER_STATUS = "2";
const RUN_ROW_ID = 1;
const CREATE_TABLE = "con_amr_order_create";
const CREATE_CHECK_MS = 3000;
const withRunRow = createGate();

export async function getActiveRun() {
  const db = await getPool();
  await ensureRunRow(db);
  const [rows] = await db.query(
    `SELECT id, order_id, task_id, order_name, status, created_at, updated_at
     FROM amr_order_run
     WHERE id = ? AND status = ?
     LIMIT 1`,
    [RUN_ROW_ID, STATUS_RUNNING]
  );
  return rows[0] || null;
}

async function recreateRunRow(db, payload) {
  await db.query(`DELETE FROM amr_order_run WHERE id = ?`, [RUN_ROW_ID]);
  await db.query(
    `INSERT INTO amr_order_run
      (id, order_id, task_id, order_name, order_json, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())`,
    [
      RUN_ROW_ID,
      payload.orderId,
      payload.taskId,
      payload.orderName,
      payload.orderJson,
      payload.status,
    ]
  );
  return RUN_ROW_ID;
}

async function upsertRunRow(db, payload) {
  await ensureRunRow(db);

  const [existing] = await db.query(
    `SELECT id, created_at, order_id, status FROM amr_order_run WHERE id = ? LIMIT 1`,
    [RUN_ROW_ID]
  );

  // Missing row or broken required fields → recreate id=1
  if (!existing.length || existing[0].created_at == null) {
    return recreateRunRow(db, payload);
  }

  try {
    const [result] = await db.query(
      `UPDATE amr_order_run
       SET order_id = ?,
           task_id = ?,
           order_name = ?,
           order_json = ?,
           status = ?,
           created_at = COALESCE(created_at, NOW()),
           updated_at = NOW()
       WHERE id = ?`,
      [
        payload.orderId,
        payload.taskId,
        payload.orderName,
        payload.orderJson,
        payload.status,
        RUN_ROW_ID,
      ]
    );

    if (!result.affectedRows) {
      return recreateRunRow(db, payload);
    }
  } catch (err) {
    // Schema/data issues → recreate row and continue
    console.error("upsertRunRow update failed, recreating id=1:", err.message);
    return recreateRunRow(db, payload);
  }

  return RUN_ROW_ID;
}

let createWatchTimer = null;
let createWatchBusy = false;

export function startOrderCreateWatcher(intervalMs = 1000) {
  if (createWatchTimer) return;
  const tick = () => {
    if (createWatchBusy) return;
    createWatchBusy = true;
    releaseRunWhenCreateEmpty()
      .catch((err) => {
        console.error("con_amr_order_create check failed:", err.message);
      })
      .finally(() => {
        createWatchBusy = false;
      });
  };
  createWatchTimer = setInterval(tick, Math.max(500, Number(intervalMs) || 1000));
  if (typeof createWatchTimer.unref === "function") createWatchTimer.unref();
}

async function createTableHasRows(db) {
  if (!(await tableExists(db, CREATE_TABLE))) return false;
  const [rows] = await db.query(`SELECT 1 FROM \`${CREATE_TABLE}\` LIMIT 1`);
  return rows.length > 0;
}

async function releaseRunWhenCreateEmpty() {
  return withRunRow(async () => {
    let last = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await releaseRunWhenCreateEmptyOnce();
        return;
      } catch (err) {
        last = err;
        if (!isRetryableLock(err) || attempt === 2) throw err;
      }
    }
    throw last;
  });
}

async function releaseRunWhenCreateEmptyOnce() {
  const db = await getPool();
  const [runs] = await db.query(
    `SELECT id
     FROM amr_order_run
     WHERE id = ? AND status = ? AND updated_at <= DATE_SUB(NOW(), INTERVAL ? SECOND)
     LIMIT 1`,
    [RUN_ROW_ID, STATUS_RUNNING, CREATE_CHECK_MS / 1000]
  );
  if (!runs.length) return;
  if (await createTableHasRows(db)) return;

  const [result] = await db.query(
    `UPDATE amr_order_run
     SET status = ?,
         order_json = '',
         updated_at = NOW()
     WHERE id = ? AND status = ? AND updated_at <= DATE_SUB(NOW(), INTERVAL ? SECOND)`,
    [STATUS_CANCELLED, RUN_ROW_ID, STATUS_RUNNING, CREATE_CHECK_MS / 1000]
  );
  if (result.affectedRows) {
    console.log("amr_order_run released: con_amr_order_create is empty");
  }
}

export function startOrder(taskId) {
  return retryLock(() => withRunRow(() => startOrderOnce(taskId)));
}

async function startOrderOnce(taskId) {
  const task = tasksService.getById(taskId);
  if (!task) {
    const error = new Error("ไม่พบ Task นี้");
    error.status = 404;
    throw error;
  }

  const orderId = makeOrderId(task.name);
  const orderJson = buildOrderJson(task, orderId);
  const payload = {
    orderId,
    taskId: task.id,
    orderName: task.name,
    orderJson: JSON.stringify(orderJson),
    status: STATUS_RUNNING,
  };

  const db = await getPool();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await ensureRunRow(conn);
    const [rows] = await conn.query(
      `SELECT id, task_id, order_id, order_name, status
       FROM amr_order_run
       WHERE id = ?
       LIMIT 1
       FOR UPDATE`,
      [RUN_ROW_ID]
    );
    const current = rows[0];
    if (current && String(current.status) === STATUS_RUNNING) {
      const error = new Error(
        current.task_id === taskId
          ? "Order นี้กำลัง Running อยู่แล้ว"
          : `มี Order อื่นกำลัง Running: ${current.order_name || current.order_id}`
      );
      error.status = 409;
      throw error;
    }

    const runId = await upsertRunRow(conn, payload);
    await conn.commit();
    return {
      runId,
      orderId,
      taskId: task.id,
      orderName: task.name,
      status: STATUS_RUNNING,
      orderJson,
    };
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* ignore rollback errors */
    }
    throw err;
  } finally {
    conn.release();
  }
}

export function cancelOrder(taskId) {
  return retryLock(() => withRunRow(() => cancelOrderOnce(taskId)));
}

async function cancelOrderOnce(taskId) {
  const db = await getPool();
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();
    await ensureRunRow(conn);

    const [rows] = await conn.query(
      `SELECT id, order_id, task_id, order_name, order_json, status, created_at
       FROM amr_order_run
       WHERE id = ? AND task_id = ? AND status = ?
       LIMIT 1
       FOR UPDATE`,
      [RUN_ROW_ID, taskId, STATUS_RUNNING]
    );

    const run = rows[0];
    if (!run) {
      const error = new Error("ไม่พบ Order ที่กำลัง Running สำหรับ Task นี้");
      error.status = 404;
      throw error;
    }

    await conn.query(
      `UPDATE amr_order_run
       SET status = ?,
           created_at = COALESCE(created_at, NOW()),
           updated_at = NOW()
       WHERE id = ?`,
      [STATUS_CANCELLED, RUN_ROW_ID]
    );

    const snapshot = run.order_json || "";

    await conn.query(
      `INSERT INTO amr_order_history (order_id, order_name, order_json, order_status, run_id, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [run.order_id, run.order_name, snapshot, HISTORY_ORDER_STATUS, RUN_ROW_ID]
    );

    await conn.query(`UPDATE amr_order_run SET order_json = '' WHERE id = ?`, [RUN_ROW_ID]);

    await conn.commit();

    return {
      runId: RUN_ROW_ID,
      orderId: run.order_id,
      taskId: run.task_id,
      orderName: run.order_name,
      status: STATUS_CANCELLED,
      historyOrderStatus: HISTORY_ORDER_STATUS,
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
