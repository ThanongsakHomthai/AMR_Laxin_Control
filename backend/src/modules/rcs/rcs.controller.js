import * as rcsService from "./rcs.service.js";

export async function getMapVertexes(req, res, next) {
  try {
    res.json(await rcsService.getMapVertexes(req.params.mapId));
  } catch (err) {
    next(err);
  }
}

export async function getOnlineAmr(_req, res, next) {
  try {
    res.json(await rcsService.getOnlineAmr());
  } catch (err) {
    next(err);
  }
}

export async function pauseAmr(req, res, next) {
  try {
    res.json(await rcsService.pauseAmr(req.body?.amrId ?? req.params.amrId ?? "1"));
  } catch (err) {
    next(err);
  }
}

export async function resumeAmr(req, res, next) {
  try {
    res.json(await rcsService.resumeAmr(req.body?.amrId ?? req.params.amrId ?? "1"));
  } catch (err) {
    next(err);
  }
}

export async function cancelTask(req, res, next) {
  try {
    res.json(await rcsService.cancelCurrentTask(req.body?.amrId ?? "1"));
  } catch (err) {
    next(err);
  }
}