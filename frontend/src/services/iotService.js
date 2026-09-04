import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

export function listDevices() {
  return api(API_PATHS.iot);
}

export function listConfigs() {
  return api(API_PATHS.iotConfig);
}

export function listStatusIo(deviceId) {
  const query = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : "";
  return api(`${API_PATHS.iotStatusIo}${query}`);
}

export function createDevice(payload) {
  return api(API_PATHS.iot, { method: "POST", body: JSON.stringify(payload) });
}

export function updateDevice(id, payload) {
  return api(API_PATHS.iotDevice(id), { method: "PUT", body: JSON.stringify(payload) });
}

export function deleteDevice(id) {
  return api(API_PATHS.iotDevice(id), { method: "DELETE" });
}

export function getDeviceIo(id) {
  return api(API_PATHS.iotIo(id));
}

export function saveDeviceIo(id, payload) {
  return api(API_PATHS.iotIo(id), { method: "PUT", body: JSON.stringify(payload) });
}
