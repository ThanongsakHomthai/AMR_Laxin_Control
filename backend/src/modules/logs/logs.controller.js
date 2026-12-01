import * as logsService from "./logs.service.js";

export async function listFiles(req, res, next) {
  try {
    res.json(await logsService.listFileLogs());
  } catch (err) {
    next(err);
  }
}

export async function readContent(req, res, next) {
  try {
    res.json(await logsService.readFileContent(req.query || {}));
  } catch (err) {
    next(err);
  }
}

export async function exportFile(req, res, next) {
  try {
    await logsService.writeFileExport(res, req.query || {});
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    next(err);
  }
}

export async function listBattery(req, res, next) {
  try {
    res.json(await logsService.listBatteryLogs());
  } catch (err) {
    next(err);
  }
}

export async function readBatteryContent(req, res, next) {
  try {
    res.json(await logsService.readBatteryContent(req.query || {}));
  } catch (err) {
    next(err);
  }
}

export async function exportBattery(req, res, next) {
  try {
    await logsService.writeBatteryExport(res, req.query || {});
    res.end();
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    next(err);
  }
}
