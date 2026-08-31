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

export function create(req, res) {
  const task = tasksService.create(req.body || {});
  res.status(201).json(task);
}

export function update(req, res) {
  const task = tasksService.update(req.params.id, req.body || {});
  if (!task) {
    res.status(404).json({ error: "ไม่พบ Task นี้" });
    return;
  }
  res.json(task);
}

export function remove(req, res) {
  const ok = tasksService.remove(req.params.id);
  if (!ok) {
    res.status(404).json({ error: "ไม่พบ Task นี้" });
    return;
  }
  res.status(204).end();
}
