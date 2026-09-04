import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

function withQuery(path, params) {
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value == null || value === "") return;
    query.set(key, String(value));
  });
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

export function getOrderLogs({ window = "", limit = 50, offset = 0 } = {}) {
  return api(withQuery(API_PATHS.logsOrders, { window, limit, offset }));
}

export function getBatteryLogs({ limit = 50, offset = 0 } = {}) {
  return api(withQuery(API_PATHS.logsBattery, { limit, offset }));
}
