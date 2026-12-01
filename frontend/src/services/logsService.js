import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";
import { getToken } from "@/utils/token.js";

function withQuery(path, params) {
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value == null || value === "") return;
    query.set(key, String(value));
  });
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

export function listLogFiles() {
  return api(API_PATHS.logsFiles);
}

export function getLogContent({ name = "", date = "" } = {}) {
  return api(withQuery(API_PATHS.logsContent, { name, date }));
}

export function listBatteryLogs() {
  return api(API_PATHS.logsBattery);
}

export function getBatteryLogContent({ amrId = "", date = "" } = {}) {
  return api(withQuery(API_PATHS.logsBatteryContent, { amrId, date }));
}

export async function downloadLogsFile(path, fallbackName) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, { headers });
  if (!response.ok) {
    const raw = await response.text();
    let message = raw.slice(0, 200);
    try {
      const data = JSON.parse(raw);
      if (data?.error || data?.message) message = data.error || data.message;
    } catch {
      /* keep the response text */
    }
    throw new Error(message || "Export failed");
  }
  const blob = await response.blob();
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const named = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("Content-Disposition") || "");
  link.href = href;
  link.download = named ? decodeURIComponent(named[1]) : fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}
