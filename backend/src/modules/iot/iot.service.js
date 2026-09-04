import { getPool, listAmrIotStatusIo, syncConIotData } from "../../db/mysql.js";

function fail(message, status = 400, field) {
  const error = new Error(message);
  error.status = status;
  if (field) error.field = field;
  throw error;
}

function mapConfigRow(row) {
  const error = String(row.error || "").trim();
  const connected = Number(row.connected) === 1 && !error;
  return {
    id: String(row.id),
    ip: String(row.ip || ""),
    port: Number(row.port),
    slave_id: Number(row.slave_id),
    error,
    connected,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapDataRow(row) {
  const error = String(row.error || "").trim();
  return {
    id: String(row.id),
    name: String(row.name || row.id),
    ip: String(row.ip || ""),
    di_count: Math.max(0, Number(row.di_count) || 0),
    do_count: Math.max(0, Number(row.do_count) || 0),
    error,
    connected: Number(row.connected) === 1 && !error,
    synced_at: row.synced_at,
    updated_at: row.updated_at,
  };
}

function sanitize(input = {}) {
  const port = Number(input.port ?? 502);
  const slaveId = Number(input.slave_id ?? input.slaveId ?? 17);
  return {
    id: String(input.id ?? "").trim(),
    ip: String(input.ip ?? input.host ?? "").trim(),
    port: Number.isFinite(port) ? port : 502,
    slave_id: Number.isFinite(slaveId) ? slaveId : 17,
  };
}

function validate(device) {
  if (!device.id) fail("กรอก id", 400, "id");
  if (!device.ip) fail("กรอก IP", 400, "ip");
  if (device.port < 1 || device.port > 65535) fail("Port ต้องอยู่ระหว่าง 1–65535", 400, "port");
  if (!Number.isInteger(device.slave_id) || device.slave_id < 0 || device.slave_id > 255) {
    fail("slave_id ต้องอยู่ระหว่าง 0–255", 400, "slave_id");
  }
}

function defaultIoName(type, index) {
  return type === "output" ? `DO${index}` : `DI${index}`;
}

function slotsFromCount(count, type, saved) {
  const total = Math.max(0, Number(count) || 0);
  const byIndex = new Map((saved || []).filter((item) => item.io_type === type).map((item) => [Number(item.io_index), item.name]));
  return Array.from({ length: total }, (_, i) => {
    const index = i + 1;
    const name = String(byIndex.get(index) ?? "").trim();
    return { index, name: name || defaultIoName(type, index) };
  });
}

async function findConfigById(db, id) {
  const [rows] = await db.query(
    `SELECT id, ip, port, slave_id, created_at, updated_at
     FROM amr_iot_config
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] ? mapConfigRow(rows[0]) : null;
}

async function findDataById(db, id) {
  const [rows] = await db.query(
    `SELECT id, name, ip, di_count, do_count, error, connected, synced_at, updated_at
     FROM amr_iot_data
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] ? mapDataRow(rows[0]) : null;
}

export async function list() {
  const db = await getPool();
  await syncConIotData(db);
  const [rows] = await db.query(
    `SELECT id, name, ip, di_count, do_count, error, connected, synced_at, updated_at
     FROM amr_iot_data
     ORDER BY name ASC, id ASC`
  );
  const [ioRows] = await db.query(
    `SELECT device_id, io_type, io_index, name
     FROM amr_iot_data_io
     ORDER BY device_id ASC, io_type ASC, io_index ASC`
  );
  const ioByDevice = new Map();
  for (const row of ioRows) {
    const id = String(row.device_id);
    if (!ioByDevice.has(id)) ioByDevice.set(id, []);
    ioByDevice.get(id).push(row);
  }
  return rows.map((row) => {
    const device = mapDataRow(row);
    const saved = ioByDevice.get(device.id) || [];
    return {
      ...device,
      inputs: slotsFromCount(device.di_count, "input", saved),
      outputs: slotsFromCount(device.do_count, "output", saved),
    };
  });
}

export async function listStatusIo(deviceId) {
  return listAmrIotStatusIo(deviceId);
}

export async function listConfig() {
  const db = await getPool();
  await syncConIotData(db);
  const [rows] = await db.query(
    `SELECT c.id, c.ip, c.port, c.slave_id, c.created_at, c.updated_at,
            COALESCE(d.error, '') AS error,
            COALESCE(d.connected, 0) AS connected
     FROM amr_iot_config c
     LEFT JOIN amr_iot_data d ON d.id = c.id
     ORDER BY c.updated_at DESC, c.id ASC`
  );
  return rows.map(mapConfigRow);
}

export async function create(input) {
  const device = sanitize(input);
  validate(device);
  const db = await getPool();
  const existing = await findConfigById(db, device.id);
  if (existing) fail("id นี้ถูกใช้แล้ว", 409, "id");

  try {
    await db.query(`INSERT INTO amr_iot_config (id, ip, port, slave_id) VALUES (?, ?, ?, ?)`, [
      device.id,
      device.ip,
      device.port,
      device.slave_id,
    ]);
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") fail("id นี้ถูกใช้แล้ว", 409, "id");
    throw err;
  }

  return findConfigById(db, device.id);
}

export async function update(id, input) {
  const currentId = String(id || "").trim();
  if (!currentId) return null;

  const db = await getPool();
  const current = await findConfigById(db, currentId);
  if (!current) return null;

  const device = sanitize({ ...current, ...input, id: input.id ?? current.id });
  validate(device);

  if (device.id !== currentId) {
    const taken = await findConfigById(db, device.id);
    if (taken) fail("id นี้ถูกใช้แล้ว", 409, "id");
  }

  try {
    await db.query(
      `UPDATE amr_iot_config
       SET id = ?, ip = ?, port = ?, slave_id = ?
       WHERE id = ?`,
      [device.id, device.ip, device.port, device.slave_id, currentId]
    );
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") fail("id นี้ถูกใช้แล้ว", 409, "id");
    throw err;
  }

  return findConfigById(db, device.id);
}

export async function remove(id) {
  const db = await getPool();
  const [result] = await db.query(`DELETE FROM amr_iot_config WHERE id = ?`, [id]);
  return result.affectedRows > 0;
}

export async function getIoNames(id, options = {}) {
  const deviceId = String(id || "").trim();
  if (!deviceId) return null;
  const db = await getPool();
  if (options.sync !== false) await syncConIotData(db);
  const device = await findDataById(db, deviceId);
  if (!device) return null;

  const [saved] = await db.query(
    `SELECT io_type, io_index, name
     FROM amr_iot_data_io
     WHERE device_id = ?
     ORDER BY io_type ASC, io_index ASC`,
    [deviceId]
  );

  return {
    device,
    inputs: slotsFromCount(device.di_count, "input", saved),
    outputs: slotsFromCount(device.do_count, "output", saved),
  };
}

export async function saveIoNames(id, input = {}) {
  const current = await getIoNames(id);
  if (!current) return null;

  const db = await getPool();
  const inputs = Array.isArray(input.inputs) ? input.inputs : current.inputs;
  const outputs = Array.isArray(input.outputs) ? input.outputs : current.outputs;

  const rows = [
    ...slotsFromCount(current.device.di_count, "input", []).map((slot) => {
      const match = inputs.find((item) => Number(item.index) === slot.index);
      return {
        type: "input",
        index: slot.index,
        name: String(match?.name ?? slot.name).trim() || defaultIoName("input", slot.index),
      };
    }),
    ...slotsFromCount(current.device.do_count, "output", []).map((slot) => {
      const match = outputs.find((item) => Number(item.index) === slot.index);
      return {
        type: "output",
        index: slot.index,
        name: String(match?.name ?? slot.name).trim() || defaultIoName("output", slot.index),
      };
    }),
  ];

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(`DELETE FROM amr_iot_data_io WHERE device_id = ?`, [current.device.id]);
    if (rows.length) {
      const placeholders = rows.map(() => "(?, ?, ?, ?)").join(", ");
      const params = rows.flatMap((row) => [current.device.id, row.type, row.index, row.name]);
      await conn.query(
        `INSERT INTO amr_iot_data_io (device_id, io_type, io_index, name) VALUES ${placeholders}`,
        params
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  return getIoNames(current.device.id, { sync: false });
}
