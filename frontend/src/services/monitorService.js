import { API_PATHS } from "@/constants/api.js";
import { LOCALE_KEY } from "@/constants/config.js";
import { translate } from "@/i18n/messages.js";
import { api } from "@/services/api.js";

function imageError(key) {
  let locale = "th";
  try {
    locale = localStorage.getItem(LOCALE_KEY) === "en" ? "en" : "th";
  } catch {
    locale = "th";
  }
  return new Error(translate(key, null, locale));
}

export function getMonitor() {
  return api(API_PATHS.monitor);
}

export function getMonitorRun() {
  return api(API_PATHS.monitorRun);
}

export function saveMonitor(payload) {
  return api(API_PATHS.monitor, { method: "PUT", body: JSON.stringify(payload) });
}

export function setMonitorStatus(itemId, on) {
  return api(API_PATHS.monitorStatus, {
    method: "PATCH",
    body: JSON.stringify({ item_id: itemId, status: on ? "1" : "0" }),
  });
}

export function setMonitorCount(itemId, count, lastOn) {
  return api(API_PATHS.monitorCount, {
    method: "PATCH",
    body: JSON.stringify({ item_id: itemId, count, lastOn: Boolean(lastOn) }),
  });
}

export function listMonitorWindows() {
  return api(API_PATHS.monitorWindows);
}

export function listMonitorConsoleLogs(query = {}) {
  const params = new URLSearchParams();
  for (const name of query.windows || []) {
    if (name) params.append("window", name);
  }
  for (const name of query.full || []) {
    if (name) params.append("full", name);
  }
  const suffix = params.toString();
  return api(API_PATHS.monitorConsoleLogs + (suffix ? `?${suffix}` : ""));
}

export function listMonitorConWindowStatus(query = {}) {
  const params = new URLSearchParams();
  if (query.window) params.set("window", query.window);
  if (query.amrId) params.set("amrId", query.amrId);
  const suffix = params.toString();
  return api(API_PATHS.monitorConWindowStatus + (suffix ? `?${suffix}` : ""));
}

export function setMonitorAutoStatus(payload = {}) {
  return api(API_PATHS.monitorAutoStatus, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function listMonitorPrograms() {
  return api(API_PATHS.monitorPrograms);
}

export function listMonitorOperators(type = "") {
  const suffix = type ? `?type=${encodeURIComponent(type)}` : "";
  return api(API_PATHS.monitorOperators + suffix);
}

export function syncMonitorRun(running) {
  return api(API_PATHS.monitorRun, {
    method: "POST",
    body: JSON.stringify({ running: Boolean(running) }),
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(imageError("tool.readImageFail"));
    reader.readAsDataURL(file);
  });
}

function payloadFromDataUrl(dataUrl, mime) {
  const raw = String(dataUrl || "");
  const comma = raw.indexOf(",");
  const data = comma >= 0 ? raw.slice(comma + 1) : raw.replace(/^data:[^;]+;base64,/, "");
  return { mime, data };
}

function fileToImagePayload(file) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type || "").startsWith("image/")) {
      reject(imageError("tool.pickImage"));
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      reject(imageError("tool.imageTooBig"));
      return;
    }
    if (file.type === "image/gif") {
      readFileAsDataUrl(file)
        .then((dataUrl) => resolve(payloadFromDataUrl(dataUrl, "image/gif")))
        .catch(reject);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const max = 1280;
      const scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
      resolve(payloadFromDataUrl(canvas.toDataURL(mime, 0.86), mime));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      readFileAsDataUrl(file)
        .then((dataUrl) => resolve(payloadFromDataUrl(dataUrl, file.type || "image/jpeg")))
        .catch(reject);
    };
    img.src = url;
  });
}

export function listMonitorImages() {
  return api(API_PATHS.monitorImages);
}

export async function uploadMonitorImage(file) {
  const payload = await fileToImagePayload(file);
  return api(API_PATHS.monitorImages, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteMonitorImage(filename) {
  return api(`${API_PATHS.monitorImages}/${encodeURIComponent(filename)}`, { method: "DELETE" });
}

export function listMonitorPictures() {
  return api(API_PATHS.monitorPictures);
}

export async function saveMonitorPicture({ statusCode, name, file, imageUrl }) {
  const payload = { statusCode, name, imageUrl: imageUrl || "" };
  if (file) {
    const uploaded = await fileToImagePayload(file);
    Object.assign(payload, uploaded);
  }
  return api(API_PATHS.monitorPictures, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteMonitorPicture(id) {
  return api(`${API_PATHS.monitorPictures}/${encodeURIComponent(id)}`, { method: "DELETE" });
}
