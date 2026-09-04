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
