import { API_PATHS } from "@/constants/api.js";
import { api } from "@/services/api.js";

export const HEARTBEAT_CHIPS = [
  { key: "amr", label: "AMR" },
  { key: "iot", label: "IoT" },
  { key: "database", label: "Database" },
  { key: "rcs", label: "RCS" },
];

export function getHeartbeat() {
  return api(API_PATHS.heartbeat);
}

export function offlineHeartbeatLabels(data) {
  const consoles = Array.isArray(data?.consoles) ? data.consoles : [];
  const items = {
    amr: consoles.find((item) => item.source === "amr"),
    iot: consoles.find((item) => item.source === "iot"),
    database: data?.database,
    rcs: data?.rcs,
  };
  return HEARTBEAT_CHIPS.filter((chip) => !items[chip.key]?.online).map((chip) => chip.label);
}
