import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

export function login(username, password) {
  return api(API_PATHS.authLogin, {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function me() {
  return api(API_PATHS.authMe);
}
