import * as iotService from "./iot.service.js";

export async function list(_req, res, next) {
  try {
    res.json(await iotService.list());
  } catch (err) {
    next(err);
  }
}

export async function listConfig(_req, res, next) {
  try {
    res.json(await iotService.listConfig());
  } catch (err) {
    next(err);
  }
}

export async function listStatusIo(req, res, next) {
  try {
    res.json(await iotService.listStatusIo(req.query.deviceId || req.query.id));
  } catch (err) {
    next(err);
  }
}

export async function create(req, res, next) {
  try {
    res.status(201).json(await iotService.create(req.body || {}));
  } catch (err) {
    next(err);
  }
}

export async function update(req, res, next) {
  try {
    const device = await iotService.update(req.params.id, req.body || {});
    if (!device) {
      res.status(404).json({ error: "ไม่พบอุปกรณ์นี้" });
      return;
    }
    res.json(device);
  } catch (err) {
    next(err);
  }
}

export async function remove(req, res, next) {
  try {
    const ok = await iotService.remove(req.params.id);
    if (!ok) {
      res.status(404).json({ error: "ไม่พบอุปกรณ์นี้" });
      return;
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function getIo(req, res, next) {
  try {
    const data = await iotService.getIoNames(req.params.id);
    if (!data) {
      res.status(404).json({ error: "ไม่พบอุปกรณ์นี้" });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function saveIo(req, res, next) {
  try {
    const data = await iotService.saveIoNames(req.params.id, req.body || {});
    if (!data) {
      res.status(404).json({ error: "ไม่พบอุปกรณ์นี้" });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
}
