import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

export function listTasks() {
  return api(API_PATHS.tasks);
}

export function getTask(id) {
  return api(API_PATHS.task(id));
}

export function createTask(payload) {
  return api(API_PATHS.tasks, { method: "POST", body: JSON.stringify(payload) });
}

export function updateTask(id, payload) {
  return api(API_PATHS.task(id), { method: "PUT", body: JSON.stringify(payload) });
}

export function deleteTask(id) {
  return api(API_PATHS.task(id), { method: "DELETE" });
}

export function importTasks(tasks) {
  return api(API_PATHS.tasksImport, { method: "PUT", body: JSON.stringify({ tasks }) });
}
