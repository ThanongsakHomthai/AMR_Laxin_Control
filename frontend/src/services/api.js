import { getToken } from "@/utils/token.js";

export async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(path, { ...options, headers });
  if (response.status === 204) return null;

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "ไม่สามารถติดต่อเซิร์ฟเวอร์ได้");
    error.status = response.status;
    if (data.field) error.field = data.field;
    throw error;
  }
  return data;
}
