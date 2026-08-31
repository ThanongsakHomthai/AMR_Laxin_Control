import mysql from "mysql2/promise";
import { env } from "../config/env.js";

let pool = null;

export async function getPool() {
  if (pool) return pool;

  const bootstrap = await mysql.createConnection({
    host: env.db.host,
    user: env.db.user,
    password: env.db.password,
    multipleStatements: true,
  });

  await bootstrap.query(
    `CREATE DATABASE IF NOT EXISTS \`${env.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await bootstrap.end();

  pool = mysql.createPool({
    host: env.db.host,
    user: env.db.user,
    password: env.db.password,
    database: env.db.database,
    waitForConnections: true,
    connectionLimit: 10,
  });

  await ensureTables(pool);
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

  await ensureColumn(db, "amr_iot_data_io", "device_id", "device_id VARCHAR(64) NOT NULL AFTER id");
  await ensureColumn(db, "amr_iot_data_io", "io_type", "io_type VARCHAR(16) NOT NULL AFTER device_id");
  await ensureColumn(db, "amr_iot_data_io", "io_index", "io_index INT NOT NULL AFTER io_type");
  await ensureColumn(
    db,
    "amr_iot_data_io",
    "name",
    "name VARCHAR(255) NOT NULL DEFAULT '' AFTER io_index"
  );

  await syncConIotData(db);

  // Fix NULL created_at if any
  if (await columnExists(db, "amr_order_run", "created_at")) {
    await db.query(`UPDATE amr_order_run SET created_at = NOW() WHERE created_at IS NULL`);
  }

  await ensureRunRow(db);
}

async function tableExists(db, table) {
  const [rows] = await db.query(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name = ?
     LIMIT 1`,
    [table]
  );
  return rows.length > 0;
}

export async function syncConIotData(db) {
  if (!(await tableExists(db, "con_iot_data")) || !(await tableExists(db, "amr_iot_data"))) return 0;

  const [source] = await db.query(
    `SELECT id, name, ip, di_count, do_count FROM con_iot_data`
  );

  for (const row of source) {
    const id = String(row.id ?? "").trim();
    if (!id) continue;
    const name = String(row.name ?? "").trim() || id;
    const ip = String(row.ip ?? "").trim();
    const diCount = Math.max(0, Number(row.di_count) || 0);
    const doCount = Math.max(0, Number(row.do_count) || 0);
    await db.query(
      `INSERT INTO amr_iot_data (id, name, ip, di_count, do_count, synced_at)
       VALUES (?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         name = VALUES(name),
         ip = VALUES(ip),
         di_count = VALUES(di_count),
         do_count = VALUES(do_count),
         synced_at = NOW()`,
      [id, name, ip, diCount, doCount]
    );
  }

  return source.length;
}

/** Ensure working row id=1 exists with required fields */
export async function ensureRunRow(db) {
  const [rows] = await db.query(`SELECT * FROM amr_order_run WHERE id = 1 LIMIT 1`);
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
