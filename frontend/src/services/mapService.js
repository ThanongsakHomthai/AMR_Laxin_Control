import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

const vertexCache = new Map();
const vertexInflight = new Map();
const VERTEX_TTL_MS = 15000;
let onlineInflight = null;
let commandChain = Promise.resolve();

function loadMapVertexes(mapId) {
  const id = Number(mapId);
  if (!Number.isInteger(id) || id <= 0) return Promise.resolve({ codes: [], parks: [], points: [] });

  const cached = vertexCache.get(id);
  if (cached && Date.now() - cached.at < VERTEX_TTL_MS) return Promise.resolve(cached.data);
  if (vertexInflight.has(id)) return vertexInflight.get(id);

  const request = api(API_PATHS.mapVertexes(id))
    .then((data) => {
      const next = {
        codes: data.codes || [],
        parks: data.parks || data.points || [],
        points: data.points || data.parks || [],
      };
      vertexCache.set(id, { at: Date.now(), data: next });
      return next;
    })
    .catch((err) => {
      vertexCache.delete(id);
      throw err;
    })
    .finally(() => {
      vertexInflight.delete(id);
    });

  vertexInflight.set(id, request);
  return request;
}

function enqueueCommand(fn) {
  const run = commandChain.then(fn, fn);
  commandChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export function getMapVertexCodes(mapId) {
  return loadMapVertexes(mapId).then((data) => data.codes || []);
}

export function getMapParks(mapId) {
  return loadMapVertexes(mapId).then((data) => data.parks || data.points || []);
}

export function getMapPoints(mapId) {
  return loadMapVertexes(mapId).then((data) => data.points || data.parks || []);
}

export function pauseAmr(amrId = "1") {
  return enqueueCommand(() =>
    api(API_PATHS.rcsPause, { method: "POST", body: JSON.stringify({ amrId }) })
  );
}

export function resumeAmr(amrId = "1") {
  return enqueueCommand(() =>
    api(API_PATHS.rcsResume, { method: "POST", body: JSON.stringify({ amrId }) })
  );
}

export function cancelTask(amrId = "1") {
  return enqueueCommand(() =>
    api(API_PATHS.rcsCancel, { method: "POST", body: JSON.stringify({ amrId }) })
  );
}

export function getOnlineAmr() {
  if (onlineInflight) return onlineInflight;
  onlineInflight = api(API_PATHS.onlineAmr)
    .then((data) => data.amrs || data.data || [])
    .finally(() => {
      onlineInflight = null;
    });
  return onlineInflight;
}
