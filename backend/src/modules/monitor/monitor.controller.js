import * as monitorService from "./monitor.service.js";

export async function get(_req, res) {
  res.json(await monitorService.get());
}

export function getRun(_req, res) {
  res.json(monitorService.getRun());
}

export async function save(req, res) {
  res.json(await monitorService.save(req.body || {}));
}

export async function setStatus(req, res) {
  res.json(await monitorService.setStatus(req.body || {}));
}

export async function setCount(req, res) {
  res.json(await monitorService.setCount(req.body || {}));
}

export async function listWindows(_req, res) {
  res.json({ windows: await monitorService.listWindows() });
}

export async function listConsoleLogs(req, res, next) {
  try {
    res.json(await monitorService.listConsoleLogs(req.query || {}));
  } catch (err) {
    next(err);
  }
}

export async function listConWindowStatus(req, res, next) {
  try {
    res.json(await monitorService.listConWindowStatusRows(req.query || {}));
  } catch (err) {
    next(err);
  }
}

export async function setAutoStatus(req, res, next) {
  try {
    res.json(await monitorService.setAutoStatus(req.body || {}));
  } catch (err) {
    next(err);
  }
}

export async function listPrograms(_req, res) {
  res.json({ programs: await monitorService.listPrograms() });
}

export async function listOperators(req, res, next) {
  try {
    res.json({ operators: await monitorService.listOperators(req.query?.type) });
  } catch (err) {
    next(err);
  }
}

export async function syncRun(req, res, next) {
  try {
    res.json(await monitorService.syncRun(Boolean(req.body?.running)));
  } catch (err) {
    next(err);
  }
}

export async function listImages(_req, res, next) {
  try {
    res.json({ images: await monitorService.listUploadedImages() });
  } catch (err) {
    next(err);
  }
}

export async function uploadImage(req, res, next) {
  try {
    res.json(await monitorService.saveUploadedImage(req.body || {}));
  } catch (err) {
    next(err);
  }
}

export async function removeImage(req, res, next) {
  try {
    res.json(await monitorService.deleteUploadedImage(req.params.file));
  } catch (err) {
    next(err);
  }
}

export async function listPictures(_req, res, next) {
  try {
    res.json({ pictures: await monitorService.listPictures() });
  } catch (err) {
    next(err);
  }
}

export async function savePicture(req, res, next) {
  try {
    res.json(await monitorService.savePicture(req.body || {}));
  } catch (err) {
    next(err);
  }
}

export async function removePicture(req, res, next) {
  try {
    res.json({ ok: await monitorService.removePicture(req.params.id) });
  } catch (err) {
    next(err);
  }
}

export function getImage(req, res) {
  const file = monitorService.getUploadedImage(req.params.file);
  if (!file) {
    res.status(404).json({ error: "ไม่พบรูป" });
    return;
  }
  res.type(file.mime).sendFile(file.path);
}
