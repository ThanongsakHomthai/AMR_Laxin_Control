import * as settingsService from "./settings.service.js";

export async function publicList(_req, res, next) {
  try {
    res.json(await settingsService.listPublicSettings());
  } catch (err) {
    next(err);
  }
}

export async function list(_req, res, next) {
  try {
    res.json(await settingsService.listSettings());
  } catch (err) {
    next(err);
  }
}

export async function save(req, res, next) {
  try {
    res.json(await settingsService.saveSettings(req.body || {}));
  } catch (err) {
    next(err);
  }
}
