import * as autoConditionService from "./autoCondition.service.js";

export async function get(_req, res) {
  res.json(await autoConditionService.get());
}

export async function save(req, res) {
  res.json(await autoConditionService.save(req.body || {}));
}
