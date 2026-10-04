import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

export function getPublicSettings() {
  return api(API_PATHS.settingsPublic);
}

export function getSettings() {
  return api(API_PATHS.settings);
}

export function saveSettings(items, extra = {}) {
  return api(API_PATHS.settings, {
    method: "PUT",
    body: JSON.stringify({ items, ...extra }),
  });
}

export function settingValue(data, key, fallback = "") {
  const row = (data?.items || []).find((item) => item.key === key);
  return row?.value == null || row.value === "" ? fallback : row.value;
}
