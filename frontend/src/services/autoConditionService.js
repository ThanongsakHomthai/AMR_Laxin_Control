import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

export function getAutoCondition() {
  return api(API_PATHS.autoCondition);
}

export function saveAutoCondition(payload) {
  return api(API_PATHS.autoCondition, { method: "PUT", body: JSON.stringify(payload) });
}
