export const TOKEN_KEY = "marco.token";
export const REMEMBER_KEY = "marco.remember";

export const API_PATHS = {
  authLogin: "/api/auth/login",
  authMe: "/api/auth/me",
  tasks: "/api/tasks",
  task: (id) => `/api/tasks/${id}`,
  ordersActive: "/api/orders/active",
  orderStart: (id) => `/api/orders/${id}/start`,
  orderCancel: (id) => `/api/orders/${id}/cancel`,
  iot: "/api/iot",
  iotDevice: (id) => `/api/iot/${encodeURIComponent(id)}`,
  iotIo: (id) => `/api/iot/${encodeURIComponent(id)}/io`,
  heartbeat: "/api/heartbeat",
};
