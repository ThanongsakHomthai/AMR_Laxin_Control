import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

export function getMonitor() {
  return api(API_PATHS.monitor);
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

export function listMonitorPrograms() {
  return api(API_PATHS.monitorPrograms);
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
    reader.onerror = () => reject(new Error("อ่านรูปไม่สำเร็จ"));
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
      reject(new Error("เลือกไฟล์รูปภาพ"));
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      reject(new Error("ไฟล์รูปใหญ่เกินไป"));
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

export async function uploadMonitorImage(file) {
  const payload = await fileToImagePayload(file);
  return api(API_PATHS.monitorImages, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
