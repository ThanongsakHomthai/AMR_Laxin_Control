import * as tasksService from "./tasks.service.js";

export function list(_req, res) {
  res.json(tasksService.list());
}

export function get(req, res) {
  const task = tasksService.getById(req.params.id);
  if (!task) {
    res.status(404).json({ error: "ไม่พบ Task นี้" });
    return;
  }
  res.json(task);
}

export async function create(req, res) {
  const task = await tasksService.create(req.body || {});
  res.status(201).json(task);
}

export async function replaceAll(req, res, next) {
  try {
    res.json(await tasksService.replaceAll(req.body?.tasks ?? req.body));
  } catch (err) {
    next(err);
  }
}

export async function update(req, res) {
  const task = await tasksService.update(req.params.id, req.body || {});
  if (!task) {
    res.status(404).json({ error: "ไม่พบ Task นี้" });
    return;
  }
  res.json(task);
}

export async function remove(req, res) {
  const ok = await tasksService.remove(req.params.id);
  if (!ok) {
    res.status(404).json({ error: "ไม่พบ Task นี้" });
    return;
  }
  res.status(204).end();
}
