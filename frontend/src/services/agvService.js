import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

export function getActiveOrder() {
  return api(API_PATHS.ordersActive);
}

export function startOrder(taskId) {
  return api(API_PATHS.orderStart(taskId), { method: "POST" });
}

export function cancelOrder(taskId) {
  return api(API_PATHS.orderCancel(taskId), { method: "POST" });
}
