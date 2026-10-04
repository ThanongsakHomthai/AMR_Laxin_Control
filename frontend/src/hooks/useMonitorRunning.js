import { useEffect, useState } from "react";
import { getMonitorRun } from "@/services/monitorService.js";
import { startPoll } from "@/utils/poll.js";

let running = false;
const listeners = new Set();
let stopPoll = null;

function notify() {
  for (const fn of listeners) fn(running);
}

async function refreshRunning() {
  const data = await getMonitorRun();
  const next = Boolean(data?.running);
  if (next === running) return;
  running = next;
  notify();
}

function ensurePoll() {
  if (stopPoll) return;
  stopPoll = startPoll(refreshRunning, 2500);
  refreshRunning().catch(() => {});
}

function subscribe(fn) {
  listeners.add(fn);
  fn(running);
  ensurePoll();
  return () => {
    listeners.delete(fn);
    if (!listeners.size && stopPoll) {
      stopPoll();
      stopPoll = null;
    }
  };
}

export function useMonitorRunning() {
  const [value, setValue] = useState(running);
  useEffect(() => subscribe(setValue), []);
  return value;
}
