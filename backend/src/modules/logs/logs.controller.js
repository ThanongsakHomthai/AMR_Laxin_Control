import * as logsService from "./logs.service.js";

export async function listOrders(req, res, next) {
  try {
    res.json(await logsService.listOrderLogs(req.query || {}));
  } catch (err) {
    next(err);
  }
}

export async function listBattery(req, res, next) {
  try {
    res.json(await logsService.listBatteryLogs(req.query || {}));
  } catch (err) {
    next(err);
  }
}

export async function exportOrders(req, res, next) {
  try {
    await logsService.writeOrderCsv(res, req.query || {});
    res.end();
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    next(err);
  }
}

export async function exportBattery(req, res, next) {
  try {
    await logsService.writeBatteryCsv(res, req.query || {});
    res.end();
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    next(err);
  }
}
