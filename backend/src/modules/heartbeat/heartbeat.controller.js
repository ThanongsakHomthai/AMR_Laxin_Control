import * as heartbeatService from "./heartbeat.service.js";

export async function ping(req, res, next) {
  try {
    const source = req.params.source || req.body?.source || req.body?.type;
    const result = await heartbeatService.ping(source, req.body || {});
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
}

export async function list(_req, res, next) {
  try {
    res.json(await heartbeatService.listStatus());
  } catch (err) {
    next(err);
  }
}

export async function getOne(req, res, next) {
  try {
    res.json(await heartbeatService.getStatus(req.params.source));
  } catch (err) {
    next(err);
  }
}
