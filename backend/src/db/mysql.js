import mysql from "mysql2/promise";
import { buildTaskCardJson } from "@aitech/shared";
import { env } from "../config/env.js";
import { createGate } from "../store/asyncGate.js";

let pool = null;
let poolStarting = null;
const tableExistsCache = new Map();
const TABLE_EXISTS_TTL_MS = 15000;
let iotSyncInflight = null;
let iotSyncLastAt = 0;
let iotSyncLastCount = 0;
const IOT_SYNC_GAP_MS = 2000;

export async function getPool() {
  if (pool) return pool;
  if (!poolStarting) {
    poolStarting = createPool().catch((err) => {
      poolStarting = null;
      throw err;
    });
  }
  return poolStarting;
}

export function isPoolReady() {
  return Boolean(pool);
}

async function createPool() {
  const connConfig = {
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    connectTimeout: 8000,
  };

  try {
    const bootstrap = await mysql.createConnection({
      ...connConfig,
      multipleStatements: true,
    });
    try {
      await bootstrap.query(
        `CREATE DATABASE IF NOT EXISTS \`${env.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } catch (err) {
      console.warn("CREATE DATABASE skipped:", err.message);
    }
    await bootstrap.end();
  } catch (err) {
    console.warn("MySQL bootstrap skipped:", err.message);
  }

  const next = mysql.createPool({
    ...connConfig,
    database: env.db.database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 40,
    connectTimeout: 8000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    idleTimeout: 60000,
    maxIdle: 5,
  });
  next.pool?.on("connection", (connection) => {
    connection.query("SET SESSION lock_wait_timeout = 8, innodb_lock_wait_timeout = 8");
  });

  const probe = await next.getConnection();
  try {
    await probe.query("SET SESSION lock_wait_timeout = 8, innodb_lock_wait_timeout = 8");
  } finally {
    probe.release();
  }

  pool = next;
  try {
    await ensureTables(next);
  } catch (err) {
    console.error("ensureTables failed:", err.message);
  }
  return pool;
}

async function columnExists(db, table, column) {
  const [rows] = await db.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
  return rows.length > 0;
}

async function ensureColumn(db, table, column, definition) {
  if (!(await columnExists(db, table, column))) {
    await db.query(`ALTER TABLE \`${table}\` ADD COLUMN ${definition}`);
  }
}

async function ensureUniqueIndex(db, table, indexName, columnsSql) {
  const [rows] = await db.query(
    `SELECT 1 FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?
     LIMIT 1`,
    [table, indexName]
  );
  if (rows.length) return;
  try {
    await db.query(`ALTER TABLE \`${table}\` ADD UNIQUE KEY \`${indexName}\` (${columnsSql})`);
  } catch (err) {
    console.error(`ensure unique ${table}.${indexName} failed:`, err.message);
  }
}

async function ensureIndex(db, table, indexName, columnsSql) {
  const [rows] = await db.query(
    `SELECT 1 FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?
     LIMIT 1`,
    [table, indexName]
  );
  if (rows.length) return;
  try {
    await db.query(`ALTER TABLE \`${table}\` ADD INDEX \`${indexName}\` (${columnsSql})`);
  } catch (err) {
    console.error(`ensure index ${table}.${indexName} failed:`, err.message);
  }
}

async function ensureTables(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_order_run (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id VARCHAR(191) NOT NULL,
      task_id VARCHAR(64) NULL,
      order_name VARCHAR(255) NOT NULL DEFAULT '',
      order_json LONGTEXT NULL,
      status VARCHAR(10) NOT NULL DEFAULT '3',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_order_id (order_id),
      INDEX idx_task_id (task_id),
      INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_order_history (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id VARCHAR(191) NOT NULL,
      order_name VARCHAR(255) NOT NULL DEFAULT '',
      order_json LONGTEXT NULL,
      order_status VARCHAR(10) NOT NULL DEFAULT '2',
      run_id INT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_order_id (order_id),
      INDEX idx_order_status (order_status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await ensureColumn(db, "amr_order_run", "task_id", "task_id VARCHAR(64) NULL AFTER order_id");
  await ensureColumn(
    db,
    "amr_order_run",
    "created_at",
    "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER status"
  );
  await ensureColumn(
    db,
    "amr_order_run",
    "updated_at",
    "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at"
  );
  await ensureColumn(
    db,
    "amr_order_history",
    "created_at",
    "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"
  );

  await db.query(`ALTER TABLE amr_order_run MODIFY order_id VARCHAR(191) NOT NULL`);
  await db.query(`ALTER TABLE amr_order_history MODIFY order_id VARCHAR(191) NOT NULL`);

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_iot_config (
      id VARCHAR(64) NOT NULL,
      ip VARCHAR(64) NOT NULL,
      port INT NOT NULL DEFAULT 502,
      slave_id INT NOT NULL DEFAULT 17,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await ensureColumn(db, "amr_iot_config", "ip", "ip VARCHAR(64) NOT NULL AFTER id");
  await ensureColumn(db, "amr_iot_config", "port", "port INT NOT NULL DEFAULT 502 AFTER ip");
  await ensureColumn(
    db,
    "amr_iot_config",
    "slave_id",
    "slave_id INT NOT NULL DEFAULT 17 AFTER port"
  );
  await ensureColumn(
    db,
    "amr_iot_config",
    "created_at",
    "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER slave_id"
  );
  await ensureColumn(
    db,
    "amr_iot_config",
    "updated_at",
    "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at"
  );

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_iot_data (
      id VARCHAR(64) NOT NULL,
      name VARCHAR(255) NOT NULL DEFAULT '',
      ip VARCHAR(64) NOT NULL DEFAULT '',
      di_count INT NOT NULL DEFAULT 0,
      do_count INT NOT NULL DEFAULT 0,
      synced_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await ensureColumn(db, "amr_iot_data", "name", "name VARCHAR(255) NOT NULL DEFAULT '' AFTER id");
  await ensureColumn(db, "amr_iot_data", "ip", "ip VARCHAR(64) NOT NULL DEFAULT '' AFTER name");
  await ensureColumn(db, "amr_iot_data", "di_count", "di_count INT NOT NULL DEFAULT 0 AFTER ip");
  await ensureColumn(db, "amr_iot_data", "do_count", "do_count INT NOT NULL DEFAULT 0 AFTER di_count");
  await ensureColumn(
    db,
    "amr_iot_data",
    "synced_at",
    "synced_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER do_count"
  );
  await ensureColumn(
    db,
    "amr_iot_data",
    "updated_at",
    "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER synced_at"
  );
  await ensureColumn(
    db,
    "amr_iot_data",
    "error",
    "error VARCHAR(255) NOT NULL DEFAULT '' AFTER do_count"
  );
  await ensureColumn(
    db,
    "amr_iot_data",
    "connected",
    "connected TINYINT(1) NOT NULL DEFAULT 0 AFTER error"
  );

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_console_heartbeat (
      source VARCHAR(16) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'ok',
      host VARCHAR(255) NOT NULL DEFAULT '',
      pid INT NULL,
      version VARCHAR(64) NOT NULL DEFAULT '',
      message VARCHAR(500) NOT NULL DEFAULT '',
      last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (source)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_iot_data_io (
      id INT AUTO_INCREMENT PRIMARY KEY,
      device_id VARCHAR(64) NOT NULL,
      io_type VARCHAR(16) NOT NULL,
      io_index INT NOT NULL,
      name VARCHAR(255) NOT NULL DEFAULT '',
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_device_io (device_id, io_type, io_index),
      INDEX idx_device_id (device_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_iot_status_io (
      id INT AUTO_INCREMENT PRIMARY KEY,
      device_id VARCHAR(64) NOT NULL,
      ip VARCHAR(64) NOT NULL DEFAULT '',
      io_type VARCHAR(8) NOT NULL,
      io_index INT NOT NULL,
      io_code VARCHAR(16) NOT NULL DEFAULT '',
      name VARCHAR(255) NOT NULL DEFAULT '',
      status TINYINT(1) NOT NULL DEFAULT 0,
      connected TINYINT(1) NOT NULL DEFAULT 0,
      error VARCHAR(255) NOT NULL DEFAULT '',
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_device_status_io (device_id, io_type, io_index),
      INDEX idx_device_id (device_id),
      INDEX idx_ip (ip),
      INDEX idx_io_code (io_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_data_task (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(191) NOT NULL,
      task_id VARCHAR(64) NOT NULL,
      task_json LONGTEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_amr_data_task_name (name),
      UNIQUE KEY uq_amr_data_task_id (task_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await ensureColumn(db, "amr_data_task", "name", "name VARCHAR(191) NOT NULL AFTER id");
  await ensureColumn(db, "amr_data_task", "task_id", "task_id VARCHAR(64) NOT NULL AFTER name");
  await ensureColumn(db, "amr_data_task", "task_json", "task_json LONGTEXT NULL AFTER task_id");
  await ensureColumn(
    db,
    "amr_data_task",
    "created_at",
    "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER task_json"
  );
  await ensureColumn(
    db,
    "amr_data_task",
    "updated_at",
    "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at"
  );
  await ensureUniqueIndex(db, "amr_data_task", "uq_amr_data_task_name", "name");
  await ensureUniqueIndex(db, "amr_data_task", "uq_amr_data_task_id", "task_id");

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_order_run_auto (
      id INT AUTO_INCREMENT PRIMARY KEY,
      window_name VARCHAR(64) NOT NULL,
      window_index INT NOT NULL DEFAULT 1,
      group_id VARCHAR(64) NOT NULL DEFAULT '',
      order_json LONGTEXT NULL,
      status VARCHAR(10) NOT NULL DEFAULT '1',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_amr_order_run_auto_window (window_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await ensureColumn(db, "amr_order_run_auto", "window_name", "window_name VARCHAR(64) NOT NULL AFTER id");
  await ensureColumn(
    db,
    "amr_order_run_auto",
    "window_index",
    "window_index INT NOT NULL DEFAULT 1 AFTER window_name"
  );
  await ensureColumn(
    db,
    "amr_order_run_auto",
    "group_id",
    "group_id VARCHAR(64) NOT NULL DEFAULT '' AFTER window_index"
  );
  await ensureColumn(db, "amr_order_run_auto", "order_json", "order_json LONGTEXT NULL AFTER group_id");
  await ensureColumn(
    db,
    "amr_order_run_auto",
    "status",
    "status VARCHAR(10) NOT NULL DEFAULT '1' AFTER order_json"
  );
  await ensureColumn(
    db,
    "amr_order_run_auto",
    "created_at",
    "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER status"
  );
  await ensureColumn(
    db,
    "amr_order_run_auto",
    "updated_at",
    "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at"
  );
  await ensureUniqueIndex(db, "amr_order_run_auto", "uq_amr_order_run_auto_window", "window_name");
  if (await columnExists(db, "amr_order_run_auto", "status")) {
    await db.query(`UPDATE amr_order_run_auto SET status = '1' WHERE status IS NULL OR status = ''`);
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_ui_operator (
      id INT AUTO_INCREMENT PRIMARY KEY,
      item_id VARCHAR(64) NOT NULL,
      type VARCHAR(32) NOT NULL,
      name VARCHAR(191) NOT NULL DEFAULT '',
      status VARCHAR(10) NOT NULL DEFAULT '1',
      ui_json LONGTEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_amr_ui_operator_item (item_id),
      INDEX idx_amr_ui_operator_type (type),
      INDEX idx_amr_ui_operator_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await ensureColumn(db, "amr_ui_operator", "item_id", "item_id VARCHAR(64) NOT NULL AFTER id");
  await ensureColumn(db, "amr_ui_operator", "type", "type VARCHAR(32) NOT NULL AFTER item_id");
  await ensureColumn(db, "amr_ui_operator", "name", "name VARCHAR(191) NOT NULL DEFAULT '' AFTER type");
  await ensureColumn(
    db,
    "amr_ui_operator",
    "program_name",
    "program_name VARCHAR(64) NOT NULL DEFAULT '' AFTER name"
  );
  await ensureColumn(
    db,
    "amr_ui_operator",
    "status",
    "status VARCHAR(10) NOT NULL DEFAULT '1' AFTER program_name"
  );
  await ensureColumn(db, "amr_ui_operator", "ui_json", "ui_json LONGTEXT NULL AFTER status");
  await ensureColumn(
    db,
    "amr_ui_operator",
    "created_at",
    "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER ui_json"
  );
  await ensureColumn(
    db,
    "amr_ui_operator",
    "updated_at",
    "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at"
  );
  await ensureUniqueIndex(db, "amr_ui_operator", "uq_amr_ui_operator_item", "item_id");
  await ensureIndex(db, "amr_ui_operator", "idx_amr_ui_operator_program", "type, program_name");

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_picture (
      id INT AUTO_INCREMENT PRIMARY KEY,
      status_code VARCHAR(32) NOT NULL DEFAULT '0',
      name VARCHAR(128) NOT NULL DEFAULT '',
      image_url VARCHAR(512) NOT NULL DEFAULT '',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_amr_picture_status (status_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_raw_data (
      amr_id VARCHAR(32) NOT NULL,
      amr_name VARCHAR(64) NOT NULL DEFAULT '',
      x DOUBLE NULL,
      y DOUBLE NULL,
      theta DOUBLE NULL,
      battery_percentile DOUBLE NULL,
      status VARCHAR(64) NOT NULL DEFAULT '',
      task_chain_id VARCHAR(64) NOT NULL DEFAULT '',
      load_status VARCHAR(32) NOT NULL DEFAULT '',
      position_name VARCHAR(128) NOT NULL DEFAULT '',
      position VARCHAR(128) NOT NULL DEFAULT '',
      un_finish_route JSON NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (amr_id),
      INDEX idx_amr_raw_data_updated (updated_at),
      INDEX idx_amr_raw_data_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await ensureColumn(db, "amr_raw_data", "amr_name", "amr_name VARCHAR(64) NOT NULL DEFAULT '' AFTER amr_id");
  await ensureColumn(db, "amr_raw_data", "x", "x DOUBLE NULL AFTER amr_name");
  await ensureColumn(db, "amr_raw_data", "y", "y DOUBLE NULL AFTER x");
  await ensureColumn(db, "amr_raw_data", "theta", "theta DOUBLE NULL AFTER y");
  await ensureColumn(db, "amr_raw_data", "battery_percentile", "battery_percentile DOUBLE NULL AFTER theta");
  await ensureColumn(db, "amr_raw_data", "status", "status VARCHAR(64) NOT NULL DEFAULT '' AFTER battery_percentile");
  await ensureColumn(db, "amr_raw_data", "task_chain_id", "task_chain_id VARCHAR(64) NOT NULL DEFAULT '' AFTER status");
  await ensureColumn(db, "amr_raw_data", "load_status", "load_status VARCHAR(32) NOT NULL DEFAULT '' AFTER task_chain_id");
  await ensureColumn(db, "amr_raw_data", "position_name", "position_name VARCHAR(128) NOT NULL DEFAULT '' AFTER load_status");
  await ensureColumn(db, "amr_raw_data", "position", "position VARCHAR(128) NOT NULL DEFAULT '' AFTER position_name");
  await ensureColumn(db, "amr_raw_data", "un_finish_route", "un_finish_route JSON NULL AFTER position");
  await ensureColumn(
    db,
    "amr_raw_data",
    "updated_at",
    "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER position"
  );

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_battery_log (
      id INT AUTO_INCREMENT PRIMARY KEY,
      amr_id VARCHAR(32) NOT NULL,
      amr_name VARCHAR(64) NOT NULL DEFAULT '',
      battery_percentile DECIMAL(5,2) NOT NULL,
      logged_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_amr_battery_log_amr (amr_id),
      INDEX idx_amr_battery_log_at (logged_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await ensureColumn(db, "amr_iot_data_io", "device_id", "device_id VARCHAR(64) NOT NULL AFTER id");
  await ensureColumn(db, "amr_iot_data_io", "io_type", "io_type VARCHAR(16) NOT NULL AFTER device_id");
  await ensureColumn(db, "amr_iot_data_io", "io_index", "io_index INT NOT NULL AFTER io_type");
  await ensureColumn(
    db,
    "amr_iot_data_io",
    "name",
    "name VARCHAR(255) NOT NULL DEFAULT '' AFTER io_index"
  );

  await ensureColumn(db, "amr_iot_status_io", "device_id", "device_id VARCHAR(64) NOT NULL AFTER id");
  await ensureColumn(db, "amr_iot_status_io", "ip", "ip VARCHAR(64) NOT NULL DEFAULT '' AFTER device_id");
  await ensureColumn(db, "amr_iot_status_io", "io_type", "io_type VARCHAR(8) NOT NULL AFTER ip");
  await ensureColumn(db, "amr_iot_status_io", "io_index", "io_index INT NOT NULL AFTER io_type");
  await ensureColumn(
    db,
    "amr_iot_status_io",
    "io_code",
    "io_code VARCHAR(16) NOT NULL DEFAULT '' AFTER io_index"
  );
  await ensureColumn(
    db,
    "amr_iot_status_io",
    "name",
    "name VARCHAR(255) NOT NULL DEFAULT '' AFTER io_code"
  );
  await ensureColumn(
    db,
    "amr_iot_status_io",
    "status",
    "status TINYINT(1) NOT NULL DEFAULT 0 AFTER name"
  );
  await ensureColumn(
    db,
    "amr_iot_status_io",
    "connected",
    "connected TINYINT(1) NOT NULL DEFAULT 0 AFTER status"
  );
  await ensureColumn(
    db,
    "amr_iot_status_io",
    "error",
    "error VARCHAR(255) NOT NULL DEFAULT '' AFTER connected"
  );
  await ensureColumn(
    db,
    "amr_iot_status_io",
    "updated_at",
    "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER error"
  );
  await ensureUniqueIndex(db, "amr_iot_status_io", "uq_device_status_io", "device_id, io_type, io_index");

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_settings (
      setting_key VARCHAR(64) NOT NULL,
      setting_value TEXT NOT NULL,
      label VARCHAR(191) NOT NULL DEFAULT '',
      hint VARCHAR(255) NOT NULL DEFAULT '',
      group_name VARCHAR(64) NOT NULL DEFAULT '',
      value_type VARCHAR(16) NOT NULL DEFAULT 'string',
      sort_order INT NOT NULL DEFAULT 0,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (setting_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS amr_setting_other (
      id TINYINT UNSIGNED NOT NULL,
      charger_min DECIMAL(6,2) NOT NULL DEFAULT 0,
      charger_max DECIMAL(6,2) NOT NULL DEFAULT 100,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await ensureColumn(
    db,
    "amr_setting_other",
    "charger_min",
    "charger_min DECIMAL(6,2) NOT NULL DEFAULT 0 AFTER id"
  );
  await ensureColumn(
    db,
    "amr_setting_other",
    "charger_max",
    "charger_max DECIMAL(6,2) NOT NULL DEFAULT 100 AFTER charger_min"
  );
  await db.query(`INSERT IGNORE INTO amr_setting_other (id, charger_min, charger_max) VALUES (1, 0, 100)`);

  await syncConIotData(db);

  // Fix NULL created_at if any
  if (await columnExists(db, "amr_order_run", "created_at")) {
    await db.query(`UPDATE amr_order_run SET created_at = NOW() WHERE created_at IS NULL`);
  }

  await ensureRunRow(db);
}

export async function tableExists(db, table) {
  const cached = tableExistsCache.get(table);
  if (cached && Date.now() - cached.at < TABLE_EXISTS_TTL_MS) return cached.exists;

  const [rows] = await db.query(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name = ?
     LIMIT 1`,
    [table]
  );
  const exists = rows.length > 0;
  tableExistsCache.set(table, { exists, at: Date.now() });
  return exists;
}

async function withTransaction(db, fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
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

export async function syncConIotData(db) {
  if (iotSyncInflight) return iotSyncInflight;
  if (iotSyncLastAt && Date.now() - iotSyncLastAt < IOT_SYNC_GAP_MS) return iotSyncLastCount;

  iotSyncInflight = runConIotSync(db)
    .then((count) => {
      iotSyncLastCount = count;
      iotSyncLastAt = Date.now();
      return count;
    })
    .finally(() => {
      iotSyncInflight = null;
    });

  return iotSyncInflight;
}

function parseIoBits(raw, count) {
  const parts = String(raw ?? "")
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const total = Math.max(Math.max(0, Number(count) || 0), parts.length);
  const bits = [];
  for (let i = 0; i < total; i += 1) {
    const part = parts[i] ?? "";
    bits.push(part === "1" || part.toLowerCase() === "true" ? 1 : 0);
  }
  return bits;
}

function defaultStatusIoName(type, index) {
  return type === "do" ? `DO${index}` : `DI${index}`;
}

async function syncAmrIotStatusIo(db) {
  if (!(await tableExists(db, "amr_iot_config")) || !(await tableExists(db, "amr_iot_status_io"))) {
    return 0;
  }

  const [configs] = await db.query(`SELECT id, ip FROM amr_iot_config`);
  const connectByIp = new Map();
  const connectById = new Map();
  if (await tableExists(db, "con_iot_connect")) {
    const [connects] = await db.query(
      `SELECT iot_id, ip, di, \`do\` AS do_bits, connected, error FROM con_iot_connect`
    );
    for (const row of connects) {
      const ip = String(row.ip ?? "").trim().toLowerCase();
      if (ip) connectByIp.set(ip, row);
      const iotId = String(row.iot_id ?? "").trim();
      if (iotId) connectById.set(iotId, row);
    }
  }

  const countById = new Map();
  if (await tableExists(db, "amr_iot_data")) {
    const [dataRows] = await db.query(`SELECT id, di_count, do_count FROM amr_iot_data`);
    for (const row of dataRows) {
      countById.set(String(row.id), {
        di: Math.max(0, Number(row.di_count) || 0),
        do: Math.max(0, Number(row.do_count) || 0),
      });
    }
  }

  const nameByKey = new Map();
  if (await tableExists(db, "amr_iot_data_io")) {
    const [names] = await db.query(`SELECT device_id, io_type, io_index, name FROM amr_iot_data_io`);
    for (const row of names) {
      const type = row.io_type === "output" || row.io_type === "do" ? "do" : "di";
      nameByKey.set(`${row.device_id}|${type}|${Number(row.io_index)}`, String(row.name ?? "").trim());
    }
  }

  const rows = [];
  for (const cfg of configs) {
    const deviceId = String(cfg.id ?? "").trim();
    const ip = String(cfg.ip ?? "").trim();
    if (!deviceId || !ip) continue;

    const connect = connectByIp.get(ip.toLowerCase()) || connectById.get(deviceId) || {};
    const counts = countById.get(deviceId) || {};
    const connected = Number(connect.connected) ? 1 : 0;
    const error = String(connect.error ?? "").trim();
    const diBits = parseIoBits(connect.di, counts.di);
    const doBits = parseIoBits(connect.do_bits, counts.do);

    diBits.forEach((status, offset) => {
      const index = offset + 1;
      rows.push({
        device_id: deviceId,
        ip,
        io_type: "di",
        io_index: index,
        io_code: `DI${index}`,
        name: nameByKey.get(`${deviceId}|di|${index}`) || defaultStatusIoName("di", index),
        status,
        connected,
        error,
      });
    });
    doBits.forEach((status, offset) => {
      const index = offset + 1;
      rows.push({
        device_id: deviceId,
        ip,
        io_type: "do",
        io_index: index,
        io_code: `DO${index}`,
        name: nameByKey.get(`${deviceId}|do|${index}`) || defaultStatusIoName("do", index),
        status,
        connected,
        error,
      });
    });
  }

  return withTransaction(db, async (conn) => {
    if (!rows.length) {
      await conn.query(`DELETE FROM amr_iot_status_io`);
      return 0;
    }

    const valueSql = rows.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
    const params = rows.flatMap((row) => [
      row.device_id,
      row.ip,
      row.io_type,
      row.io_index,
      row.io_code,
      row.name,
      row.status,
      row.connected,
      row.error,
    ]);
    await conn.query(
      `INSERT INTO amr_iot_status_io
         (device_id, ip, io_type, io_index, io_code, name, status, connected, error)
       VALUES ${valueSql}
       ON DUPLICATE KEY UPDATE
         ip = VALUES(ip),
         io_code = VALUES(io_code),
         name = VALUES(name),
         status = VALUES(status),
         connected = VALUES(connected),
         error = VALUES(error),
         updated_at = NOW()`,
      params
    );

    const keepTuples = rows.map(() => "(?, ?, ?)").join(", ");
    await conn.query(
      `DELETE FROM amr_iot_status_io
       WHERE (device_id, io_type, io_index) NOT IN (${keepTuples})`,
      rows.flatMap((row) => [row.device_id, row.io_type, row.io_index])
    );

    return rows.length;
  });
}

export async function listAmrIotStatusIo(deviceId) {
  const db = await getPool();
  await syncConIotData(db);
  if (!(await tableExists(db, "amr_iot_status_io"))) return [];

  const id = String(deviceId || "").trim();
  const [rows] = id
    ? await db.query(
        `SELECT device_id, ip, io_type, io_index, io_code, name, status, connected, error, updated_at
         FROM amr_iot_status_io
         WHERE device_id = ?
         ORDER BY io_type ASC, io_index ASC`,
        [id]
      )
    : await db.query(
        `SELECT device_id, ip, io_type, io_index, io_code, name, status, connected, error, updated_at
         FROM amr_iot_status_io
         ORDER BY device_id ASC, io_type ASC, io_index ASC`
      );

  return rows.map((row) => ({
    deviceId: String(row.device_id),
    ip: String(row.ip || ""),
    ioType: String(row.io_type),
    ioIndex: Number(row.io_index) || 0,
    ioCode: String(row.io_code || ""),
    name: String(row.name || ""),
    status: Number(row.status) ? 1 : 0,
    connected: Number(row.connected) ? 1 : 0,
    error: String(row.error || ""),
    updatedAt: row.updated_at,
  }));
}

async function runConIotSync(db) {
  let count = 0;
  if ((await tableExists(db, "con_iot_data")) && (await tableExists(db, "amr_iot_data"))) {
    const hasConnect = await tableExists(db, "con_iot_connect");
    const [source] = await db.query(
      hasConnect
        ? `SELECT d.id, d.name, d.ip, d.di_count, d.do_count,
                  COALESCE(c.error, '') AS error,
                  COALESCE(c.connected, 0) AS connected
           FROM con_iot_data d
           LEFT JOIN con_iot_connect c
             ON c.iot_id COLLATE utf8mb4_unicode_ci = d.id COLLATE utf8mb4_unicode_ci`
        : `SELECT id, name, ip, di_count, do_count, '' AS error, 0 AS connected FROM con_iot_data`
    );

    const keepIds = [];
    const params = [];
    const valueSql = [];
    for (const row of source) {
      const id = String(row.id ?? "").trim();
      if (!id) continue;
      keepIds.push(id);
      valueSql.push("(?, ?, ?, ?, ?, ?, ?, NOW())");
      params.push(
        id,
        String(row.name ?? "").trim() || id,
        String(row.ip ?? "").trim(),
        Math.max(0, Number(row.di_count) || 0),
        Math.max(0, Number(row.do_count) || 0),
        String(row.error ?? "").trim(),
        Number(row.connected) ? 1 : 0
      );
    }

    count = await withTransaction(db, async (conn) => {
      if (valueSql.length) {
        await conn.query(
          `INSERT INTO amr_iot_data (id, name, ip, di_count, do_count, error, connected, synced_at)
           VALUES ${valueSql.join(", ")}
           ON DUPLICATE KEY UPDATE
             name = VALUES(name),
             ip = VALUES(ip),
             di_count = VALUES(di_count),
             do_count = VALUES(do_count),
             error = VALUES(error),
             connected = VALUES(connected),
             synced_at = NOW()`,
          params
        );
      }

      if (keepIds.length === 0) {
        await conn.query(`DELETE FROM amr_iot_data_io`);
        await conn.query(`DELETE FROM amr_iot_data`);
      } else {
        const placeholders = keepIds.map(() => "?").join(", ");
        await conn.query(
          `DELETE FROM amr_iot_data_io WHERE device_id NOT IN (${placeholders})`,
          keepIds
        );
        await conn.query(`DELETE FROM amr_iot_data WHERE id NOT IN (${placeholders})`, keepIds);
      }

      return keepIds.length;
    });
  }

  await syncAmrIotStatusIo(db);
  return count;
}

/** Ensure working row id=1 exists with required fields */
export async function ensureRunRow(db) {
  const [rows] = await db.query(
    `SELECT id, order_id, order_name, status, created_at, updated_at
     FROM amr_order_run WHERE id = 1 LIMIT 1`
  );
  if (!rows.length) {
    await db.query(
      `INSERT INTO amr_order_run (id, order_id, task_id, order_name, order_json, status, created_at, updated_at)
       VALUES (1, '', NULL, '', '', '1', NOW(), NOW())`
    );
    return;
  }

  const row = rows[0];
  const needsRepair =
    row.order_id == null ||
    row.order_name == null ||
    row.status == null ||
    row.created_at == null ||
    row.updated_at == null;

  if (needsRepair) {
    await db.query(
      `UPDATE amr_order_run
       SET order_id = COALESCE(order_id, ''),
           order_name = COALESCE(order_name, ''),
           status = COALESCE(status, '1'),
           order_json = COALESCE(order_json, ''),
           created_at = COALESCE(created_at, NOW()),
           updated_at = COALESCE(updated_at, NOW())
       WHERE id = 1`
    );
  }
}

export async function upsertAmrDataTask(task) {
  const name = String(task?.name || "").trim().slice(0, 191);
  const taskId = String(task?.id || "").trim();
  if (!name || !taskId) return;

  const db = await getPool();
  const taskJson = JSON.stringify(buildTaskCardJson(task));

  await db.query(`DELETE FROM amr_data_task WHERE task_id = ? AND name <> ?`, [taskId, name]);
  await db.query(
    `INSERT INTO amr_data_task (name, task_id, task_json)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE
       task_id = VALUES(task_id),
       task_json = VALUES(task_json),
       updated_at = NOW()`,
    [name, taskId, taskJson]
  );
}

export async function deleteAmrDataTask(task) {
  const taskId = String(task?.id || "").trim();
  const name = String(task?.name || "").trim();
  if (!taskId && !name) return;

  const db = await getPool();
  if (taskId && name) {
    await db.query(`DELETE FROM amr_data_task WHERE task_id = ? OR name = ?`, [taskId, name]);
    return;
  }
  if (taskId) {
    await db.query(`DELETE FROM amr_data_task WHERE task_id = ?`, [taskId]);
    return;
  }
  await db.query(`DELETE FROM amr_data_task WHERE name = ?`, [name]);
}

function parseStoredJson(raw) {
  if (raw == null || raw === "") return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

export async function getAmrDataTaskJsonByNames(names) {
  const unique = [...new Set((names || []).map((name) => String(name || "").trim().slice(0, 191)).filter(Boolean))];
  const map = new Map();
  if (!unique.length) return map;

  const db = await getPool();
  const placeholders = unique.map(() => "?").join(", ");
  const [rows] = await db.query(
    `SELECT name, task_json FROM amr_data_task WHERE name IN (${placeholders})`,
    unique
  );
  for (const row of rows) {
    map.set(String(row.name), parseStoredJson(row.task_json));
  }
  return map;
}

function isRetryableLock(err) {
  const errno = Number(err?.errno);
  const code = String(err?.code || "");
  return errno === 1213 || errno === 1205 || code === "ER_LOCK_DEADLOCK" || code === "ER_LOCK_WAIT_TIMEOUT";
}

const withAutoTable = createGate();

function withAutoWrite(fn) {
  return withAutoTable(async () => {
    let last = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await fn();
      } catch (err) {
        last = err;
        if (!isRetryableLock(err) || attempt === 2) throw err;
      }
    }
    throw last;
  });
}

export function saveAmrOrderRunAuto(windows = []) {
  return withAutoWrite(() => saveAmrOrderRunAutoNow(windows));
}

async function saveAmrOrderRunAutoNow(windows = []) {
  const db = await getPool();
  const rows = [];
  for (const window of windows) {
    const windowName = String(window.window_name || "").trim().slice(0, 64);
    if (!windowName) continue;
    rows.push({
      windowName,
      windowIndex: Number(window.window_index) || rows.length + 1,
      groupId: String(window.group_id || ""),
      orderJson: JSON.stringify(window.order_json ?? null),
    });
  }
  rows.sort((a, b) => a.windowName.localeCompare(b.windowName));

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    for (const row of rows) {
      await conn.query(
        `INSERT INTO amr_order_run_auto (window_name, window_index, group_id, order_json, status)
         VALUES (?, ?, ?, ?, '1')
         ON DUPLICATE KEY UPDATE
           window_index = VALUES(window_index),
           group_id = VALUES(group_id),
           order_json = VALUES(order_json),
           updated_at = NOW()`,
        [row.windowName, row.windowIndex, row.groupId, row.orderJson]
      );
    }
    if (rows.length) {
      const keep = rows.map((row) => row.windowName);
      const placeholders = keep.map(() => "?").join(", ");
      await conn.query(`DELETE FROM amr_order_run_auto WHERE window_name NOT IN (${placeholders})`, keep);
    } else {
      await conn.query(`DELETE FROM amr_order_run_auto`);
    }
    await conn.commit();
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

export async function listAmrOrderRunAuto() {
  const db = await getPool();
  const [rows] = await db.query(
    `SELECT window_name, window_index, group_id, status
     FROM amr_order_run_auto
     ORDER BY window_index ASC, window_name ASC`
  );
  return rows.map((row) => ({
    window_name: String(row.window_name || "").trim(),
    window_index: Number(row.window_index) || 0,
    group_id: String(row.group_id || ""),
    status: String(row.status ?? "1"),
  }));
}

export function updateAmrOrderRunAutoStatus(windowName, status) {
  return withAutoWrite(() => updateAmrOrderRunAutoStatusNow(windowName, status));
}

async function updateAmrOrderRunAutoStatusNow(windowName, status) {
  const name = String(windowName || "").trim().slice(0, 64);
  if (!name) return false;
  const value = String(status ?? "").trim().slice(0, 10) || "1";
  const db = await getPool();
  const [result] = await db.query(
    `UPDATE amr_order_run_auto SET status = ?, updated_at = NOW() WHERE window_name = ?`,
    [value, name]
  );
  if (result.affectedRows) return true;
  const [loose] = await db.query(
    `UPDATE amr_order_run_auto SET status = ?, updated_at = NOW() WHERE LOWER(TRIM(window_name)) = LOWER(?)`,
    [value, name]
  );
  return Boolean(loose.affectedRows);
}

export function setAllAmrOrderRunAutoStatus(status) {
  return withAutoWrite(() => setAllAmrOrderRunAutoStatusNow(status));
}

async function setAllAmrOrderRunAutoStatusNow(status) {
  const value = String(status ?? "").trim().slice(0, 10) || "1";
  if (value !== "1" && value !== "3") return 0;
  const db = await getPool();
  const [result] = await db.query(`UPDATE amr_order_run_auto SET status = ?, updated_at = NOW()`, [value]);
  return Number(result.affectedRows) || 0;
}

export function updateAmrOrderRunAutoStatuses(updates = []) {
  return withAutoWrite(() => updateAmrOrderRunAutoStatusesNow(updates));
}

async function updateAmrOrderRunAutoStatusesNow(updates = []) {
  const rows = (Array.isArray(updates) ? updates : [])
    .map((item) => ({
      window_name: String(item?.window_name || "").trim().slice(0, 64),
      status: String(item?.status ?? "").trim() === "3" ? "3" : "1",
    }))
    .filter((item) => item.window_name)
    .sort((a, b) => a.window_name.localeCompare(b.window_name));
  if (!rows.length) return 0;
  const db = await getPool();
  const cases = rows.map(() => "WHEN window_name = ? THEN ?").join(" ");
  const params = [];
  for (const row of rows) {
    params.push(row.window_name, row.status);
  }
  const names = rows.map((row) => row.window_name);
  params.push(...names);
  const placeholders = names.map(() => "?").join(", ");
  const [result] = await db.query(
    `UPDATE amr_order_run_auto SET status = CASE ${cases} ELSE status END, updated_at = NOW() WHERE window_name IN (${placeholders})`,
    params
  );
  return Number(result.affectedRows) || 0;
}

export async function saveAmrUiOperator(items = [], { preserveTypes = [] } = {}) {
  const db = await getPool();
  const keep = [];
  const preserved = [...new Set((preserveTypes || []).map((type) => String(type || "").trim()).filter(Boolean))];

  for (const item of items) {
    const itemId = String(item.item_id || "").trim().slice(0, 64);
    const type = String(item.type || "").trim().slice(0, 32);
    if (!itemId || !type) continue;
    keep.push(itemId);
    const programName = String(item.program_name || item.programName || "").trim().slice(0, 64);
    await db.query(
      `INSERT INTO amr_ui_operator (item_id, type, name, program_name, status, ui_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         type = VALUES(type),
         name = VALUES(name),
         program_name = VALUES(program_name),
         ui_json = VALUES(ui_json),
         updated_at = NOW()`,
      [
        itemId,
        type,
        String(item.name || "").trim().slice(0, 191),
        programName,
        String(item.status ?? "1").trim().slice(0, 10) || "1",
        JSON.stringify(item.ui_json ?? null),
      ]
    );
  }

  if (keep.length) {
    const placeholders = keep.map(() => "?").join(", ");
    if (preserved.length) {
      const typePh = preserved.map(() => "?").join(", ");
      await db.query(
        `DELETE FROM amr_ui_operator WHERE item_id NOT IN (${placeholders}) AND type NOT IN (${typePh})`,
        [...keep, ...preserved]
      );
    } else {
      await db.query(`DELETE FROM amr_ui_operator WHERE item_id NOT IN (${placeholders})`, keep);
    }
  } else if (preserved.length) {
    const typePh = preserved.map(() => "?").join(", ");
    await db.query(`DELETE FROM amr_ui_operator WHERE type NOT IN (${typePh})`, preserved);
  } else {
    await db.query(`DELETE FROM amr_ui_operator`);
  }
}

export async function getAmrUiOperatorStatuses(itemIds = []) {
  const ids = [...new Set((itemIds || []).map((id) => String(id || "").trim().slice(0, 64)).filter(Boolean))];
  const map = new Map();
  if (!ids.length) return map;
  const db = await getPool();
  const placeholders = ids.map(() => "?").join(", ");
  const [rows] = await db.query(
    `SELECT item_id, status FROM amr_ui_operator WHERE item_id IN (${placeholders})`,
    ids
  );
  for (const row of rows) {
    map.set(String(row.item_id), String(row.status ?? "1"));
  }
  return map;
}

export async function resetAmrUiOperatorStatuses({ excludeTypes = ["park"] } = {}) {
  const db = await getPool();
  const excluded = [...new Set((excludeTypes || []).map((type) => String(type || "").trim()).filter(Boolean))];
  if (excluded.length) {
    const placeholders = excluded.map(() => "?").join(", ");
    await db.query(
      `UPDATE amr_ui_operator SET status = '0', updated_at = NOW() WHERE type NOT IN (${placeholders})`,
      excluded
    );
    return;
  }
  await db.query(`UPDATE amr_ui_operator SET status = '0', updated_at = NOW()`);
}

export async function updateAmrUiOperatorStatus(itemId, status) {
  const id = String(itemId || "").trim().slice(0, 64);
  if (!id) return false;
  const value = status === true || status === 1 || String(status) === "1" ? "1" : "0";
  const db = await getPool();
  const [result] = await db.query(
    `UPDATE amr_ui_operator SET status = ?, updated_at = NOW() WHERE item_id = ?`,
    [value, id]
  );
  return Boolean(result.affectedRows);
}

export async function updateAmrUiOperatorStatusValue(itemId, status) {
  const id = String(itemId || "").trim().slice(0, 64);
  if (!id) return false;
  const value = String(status ?? "").trim().slice(0, 10) || "0";
  const db = await getPool();
  const [result] = await db.query(
    `UPDATE amr_ui_operator SET status = ?, updated_at = NOW() WHERE item_id = ?`,
    [value, id]
  );
  return Boolean(result.affectedRows);
}

let numericSyncInflight = null;
let numericSyncLastAt = 0;
let numericSyncLastCount = 0;
const NUMERIC_SYNC_GAP_MS = 2000;

function numericStatusValue(value) {
  return value === true || Number(value) === 1 || String(value).trim() === "1" ? "1" : "0";
}

export async function syncConAmrNumericToOperator() {
  if (numericSyncInflight) return numericSyncInflight;
  if (numericSyncLastAt && Date.now() - numericSyncLastAt < NUMERIC_SYNC_GAP_MS) return numericSyncLastCount;

  numericSyncInflight = runConAmrNumericSync()
    .then((count) => {
      numericSyncLastCount = count;
      numericSyncLastAt = Date.now();
      return count;
    })
    .finally(() => {
      numericSyncInflight = null;
    });

  return numericSyncInflight;
}

async function runConAmrNumericSync() {
  const db = await getPool();
  if (!(await tableExists(db, "con_amr_numeric")) || !(await tableExists(db, "amr_ui_operator"))) {
    return 0;
  }

  const [rows] = await db.query(`SELECT program_name, status FROM con_amr_numeric`);
  const byName = new Map();
  for (const row of rows || []) {
    const name = String(row.program_name || "").trim();
    if (!name) continue;
    const status = numericStatusValue(row.status);
    const key = name.toLowerCase();
    if (status === "1" || !byName.has(key)) byName.set(key, { name, status });
  }

  let updated = 0;
  for (const { name, status } of byName.values()) {
    const [byProgram] = await db.query(
      `UPDATE amr_ui_operator
       SET status = ?, updated_at = NOW()
       WHERE type = 'numeric' AND LOWER(TRIM(program_name)) = LOWER(?)`,
      [status, name]
    );
    updated += Number(byProgram.affectedRows) || 0;
    if (byProgram.affectedRows) continue;

    const [byNameMatch] = await db.query(
      `UPDATE amr_ui_operator
       SET status = ?, program_name = ?, updated_at = NOW()
       WHERE type = 'numeric'
         AND (program_name IS NULL OR TRIM(program_name) = '')
         AND LOWER(TRIM(name)) = LOWER(?)`,
      [status, name, name]
    );
    updated += Number(byNameMatch.affectedRows) || 0;
  }
  return updated;
}

export async function getAmrUiOperatorByItemId(itemId) {
  const id = String(itemId || "").trim().slice(0, 64);
  if (!id) return null;
  const db = await getPool();
  const [rows] = await db.query(
    `SELECT item_id, type, name, status, ui_json FROM amr_ui_operator WHERE item_id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) return null;
  const row = rows[0];
  return {
    item_id: String(row.item_id || ""),
    type: String(row.type || ""),
    name: String(row.name || "").trim(),
    status: String(row.status ?? "1"),
    ui_json: parseStoredJson(row.ui_json),
  };
}

export async function listAmrUiOperators(type = "") {
  const db = await getPool();
  if (!(await tableExists(db, "amr_ui_operator"))) return [];
  const t = String(type || "").trim().slice(0, 32);
  const [rows] = t
    ? await db.query(
        `SELECT item_id, type, name, status, ui_json FROM amr_ui_operator WHERE type = ? ORDER BY name ASC, item_id ASC`,
        [t]
      )
    : await db.query(
        `SELECT item_id, type, name, status, ui_json FROM amr_ui_operator ORDER BY type ASC, name ASC, item_id ASC`
      );
  return rows.map((row) => {
    let ui = null;
    try {
      ui = row.ui_json ? (typeof row.ui_json === "string" ? JSON.parse(row.ui_json) : row.ui_json) : null;
    } catch {
      ui = null;
    }
    return {
      item_id: String(row.item_id || ""),
      type: String(row.type || ""),
      name: String(row.name || "").trim(),
      status: String(row.status ?? "1"),
      mode: String(ui?.mode || "").trim(),
      ui_json: ui,
    };
  });
}

let batteryPruneAt = 0;
const BATTERY_PRUNE_GAP_MS = 60 * 60 * 1000;

export async function logAmrBattery(amrs = []) {
  const rows = (Array.isArray(amrs) ? amrs : [])
    .map((item) => {
      const amrId = String(item?.id || item?.amrId || "").trim().slice(0, 32);
      const pct = Number(item?.batteryPercentile);
      if (!amrId || !Number.isFinite(pct)) return null;
      return [amrId, String(item?.name || "").trim().slice(0, 64), Math.round(pct * 100) / 100];
    })
    .filter(Boolean);
  if (!rows.length) return 0;

  const db = await getPool();
  await db.query(`INSERT INTO amr_battery_log (amr_id, amr_name, battery_percentile) VALUES ?`, [rows]);

  if (Date.now() - batteryPruneAt >= BATTERY_PRUNE_GAP_MS) {
    batteryPruneAt = Date.now();
    await db.query(`DELETE FROM amr_battery_log WHERE logged_at < DATE_SUB(NOW(), INTERVAL 1 MONTH)`);
  }
  return rows.length;
}

export async function listAmrPictures() {
  const db = await getPool();
  const [rows] = await db.query(
    `SELECT id, status_code, name, image_url, updated_at
     FROM amr_picture
     ORDER BY status_code ASC, id ASC`
  );
  return (rows || []).map((row) => ({
    id: Number(row.id),
    statusCode: String(row.status_code || "").trim(),
    name: String(row.name || "").trim(),
    imageUrl: String(row.image_url || "").trim(),
    updatedAt: row.updated_at,
  }));
}

export async function upsertAmrPicture(input = {}) {
  const db = await getPool();
  const id = Number(input.id);
  const statusCode = String(input.statusCode ?? input.status_code ?? "0").trim().slice(0, 32) || "0";
  const name = String(input.name || "").trim().slice(0, 128);
  const imageUrl = String(input.imageUrl ?? input.image_url ?? "").trim().slice(0, 512);
  if (!imageUrl) {
    const err = new Error("ต้องมี image url");
    err.status = 400;
    throw err;
  }
  if (Number.isFinite(id) && id > 0) {
    await db.query(
      `UPDATE amr_picture SET status_code = ?, name = ?, image_url = ?, updated_at = NOW() WHERE id = ?`,
      [statusCode, name, imageUrl, id]
    );
    return { id, statusCode, name, imageUrl };
  }
  const [result] = await db.query(
    `INSERT INTO amr_picture (status_code, name, image_url) VALUES (?, ?, ?)`,
    [statusCode, name, imageUrl]
  );
  return { id: Number(result.insertId), statusCode, name, imageUrl };
}

export async function deleteAmrPicture(pictureId) {
  const id = Number(pictureId);
  if (!Number.isFinite(id) || id <= 0) return false;
  const db = await getPool();
  const [result] = await db.query(`DELETE FROM amr_picture WHERE id = ?`, [id]);
  return Boolean(result.affectedRows);
}

function mapConWindowStatusRow(row) {
  return {
    windowKey: String(row.window_key || "").trim(),
    windowName: String(row.window_name || "").trim(),
    source: String(row.source || "").trim(),
    sourceId: String(row.source_id || "").trim(),
    amrId: String(row.amr_id || "").trim(),
    type: String(row.type || "").trim(),
    status: String(row.status ?? "").trim(),
    updatedAt: row.updated_at,
  };
}

export async function listConWindowStatus(filters = {}) {
  const db = await getPool();
  if (!(await tableExists(db, "con_window_status"))) return [];
  const windowName = String(filters.windowName || filters.window || "").trim().slice(0, 64);
  const amrId = String(filters.amrId || "").trim().slice(0, 32);
  const where = [];
  const params = [];
  if (windowName) {
    where.push("window_name = ?");
    params.push(windowName);
  }
  if (amrId) {
    where.push("amr_id = ?");
    params.push(amrId);
  }
  try {
    const [rows] = await db.query(
      `SELECT window_key, window_name, source, source_id, amr_id, type, status, updated_at
       FROM con_window_status
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY amr_id ASC, window_name ASC, window_key ASC`,
      params
    );
    return (rows || []).map(mapConWindowStatusRow);
  } catch {
    return [];
  }
}

export async function listConAmrBatteryStatus(amrIds) {
  const ids = [...new Set((amrIds || []).map((id) => String(id || "").trim().slice(0, 64)).filter(Boolean))];
  if (!ids.length) return [];
  const db = await getPool();
  if (!(await tableExists(db, "con_amr_battery_status"))) return [];
  const placeholders = ids.map(() => "?").join(", ");
  try {
    const [rows] = await db.query(
      `SELECT DISTINCT amr_id
       FROM con_amr_battery_status
       WHERE amr_id IN (${placeholders}) AND status = 3`,
      ids
    );
    return (rows || []).map((row) => ({
      amrId: String(row.amr_id ?? "").trim(),
      status: "3",
    }));
  } catch {
    return [];
  }
}

export async function listConWindowStatusByAmr(amrId) {
  const id = String(amrId || "").trim().slice(0, 32);
  if (!id) return [];
  return listConWindowStatus({ amrId: id });
}

export async function listConWindowStatusByAmrIds(amrIds) {
  const ids = [...new Set((amrIds || []).map((id) => String(id || "").trim().slice(0, 32)).filter(Boolean))];
  if (!ids.length) return [];
  const db = await getPool();
  if (!(await tableExists(db, "con_window_status"))) return [];
  const placeholders = ids.map(() => "?").join(", ");
  try {
    const [rows] = await db.query(
      `SELECT window_key, window_name, source, source_id, amr_id, type, status, updated_at
       FROM con_window_status
       WHERE amr_id IN (${placeholders})
       ORDER BY amr_id ASC, window_name ASC, window_key ASC`,
      ids
    );
    return (rows || []).map(mapConWindowStatusRow);
  } catch {
    return [];
  }
}

function consoleLogTime(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

export async function listConsoleLogWindows() {
  const db = await getPool();
  if (!(await tableExists(db, "con_amr_console_logs"))) return [];
  const [rows] = await db.query(
    `SELECT DISTINCT window_key AS name
     FROM con_amr_console_logs
     WHERE window_key IS NOT NULL AND TRIM(window_key) <> ''
     ORDER BY window_key ASC`
  );
  return (rows || []).map((row) => String(row.name || "").trim()).filter(Boolean);
}

export async function listConsoleLogsByWindow(windowKey, limit = 10) {
  const key = String(windowKey || "").trim().slice(0, 64);
  const cap = Math.min(400, Math.max(1, Math.round(Number(limit) || 10)));
  if (!key) return [];
  const db = await getPool();
  if (!(await tableExists(db, "con_amr_console_logs"))) return [];
  const [rows] = await db.query(
    `SELECT id, window_key, window_name, kind, source, message, created_at
     FROM con_amr_console_logs
     WHERE window_key = ?
     ORDER BY id DESC
     LIMIT ${cap}`,
    [key]
  );
  return (rows || []).map((row) => ({
    id: Number(row.id) || 0,
    windowKey: String(row.window_key || "").trim(),
    windowName: String(row.window_name || "").trim(),
    kind: String(row.kind || "").trim(),
    source: String(row.source || "").trim(),
    message: String(row.message || ""),
    createdAt: consoleLogTime(row.created_at),
  }));
}
