import { LOCALE_KEY } from "@/constants/config.js";
import { translate } from "@/i18n/messages.js";
import { getToken } from "@/utils/token.js";

function networkError() {
  const locale = (() => {
    try {
      return localStorage.getItem(LOCALE_KEY) === "en" ? "en" : "th";
    } catch {
      return "th";
    }
  })();
  return new Error(translate("error.network", null, locale));
}

const PAGE_DELAY_MS = 1000;
const RETRY_GAP_MS = 1000;
const GET_RETRY_TIMES = 2;
const MUTATION_RETRY_TIMES = 1;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const startedAt = Date.now();
let startGate = null;
const inflightGets = new Map();

function waitForStartDelay() {
  if (!startGate) {
    startGate = sleep(Math.max(0, PAGE_DELAY_MS - (Date.now() - startedAt)));
  }
  return startGate;
}

function requestMethod(options) {
  return String(options.method || "GET").toUpperCase();
}

function isGet(options) {
  return requestMethod(options) === "GET" && !options.body;
}

function shouldRetry(method, response, bodyText) {
  if (method !== "GET") return false;
  if (!response) return true;
  if (response.status === 502 || response.status === 503 || response.status === 504) return true;
  return response.status === 500 && /ECONNREFUSED|proxy error|ECONNRESET/i.test(bodyText || "");
}

async function sendRequest(path, options = {}) {
  await waitForStartDelay();

  const method = requestMethod(options);
  const retryTimes = Number(options.retry) > 0
    ? Math.round(Number(options.retry))
    : isGet(options)
      ? GET_RETRY_TIMES
      : MUTATION_RETRY_TIMES;

  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let lastError = null;
  for (let attempt = 1; attempt <= retryTimes; attempt += 1) {
    try {
      const response = await fetch(path, { ...options, method, headers });
      if (response.status === 204) return null;

      const raw = await response.text();
      let data = {};
      if (raw) {
        try {
          data = JSON.parse(raw);
        } catch {
          data = { error: raw.slice(0, 200) };
        }
      }

      if (response.ok) return data;

      if (attempt < retryTimes && shouldRetry(method, response, raw)) {
        await sleep(RETRY_GAP_MS);
        continue;
      }

      const error = new Error(data.error || networkError().message);
      error.status = response.status;
      if (data.field) error.field = data.field;
      if (Array.isArray(data.offline)) error.offline = data.offline;
      if (Array.isArray(data.failedWindows)) error.failedWindows = data.failedWindows;
      throw error;
    } catch (err) {
      if (err.status) throw err;
      lastError = err;
      if (attempt < retryTimes && method === "GET") {
        await sleep(RETRY_GAP_MS);
        continue;
      }
      const error = networkError();
      error.cause = err;
      throw error;
    }
  }

  throw lastError || networkError();
}

export async function api(path, options = {}) {
  if (!isGet(options) || options.coalesce === false) {
    return sendRequest(path, options);
  }

  const key = path;
  if (inflightGets.has(key)) return inflightGets.get(key);

  const request = sendRequest(path, options).finally(() => {
    inflightGets.delete(key);
  });
  inflightGets.set(key, request);
  return request;
}
