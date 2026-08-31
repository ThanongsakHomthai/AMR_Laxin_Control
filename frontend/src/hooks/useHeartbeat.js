import { useEffect, useState } from "react";
import { getHeartbeat } from "@/services/heartbeatService.js";

const POLL_MS = 3000;

function emptyItem(source) {
  return { source, online: false, status: "unknown", lastSeenAt: null };
}

const EMPTY = {
  amr: emptyItem("amr"),
  iot: emptyItem("iot"),
  database: emptyItem("database"),
};

function pickConsole(consoles, source) {
  return consoles?.find((item) => item.source === source) || emptyItem(source);
}

export function useHeartbeat() {
  const [status, setStatus] = useState(EMPTY);

  useEffect(() => {
    let cancelled = false;

    async function tick() {
      try {
        const data = await getHeartbeat();
        if (cancelled) return;
        setStatus({
          amr: pickConsole(data.consoles, "amr"),
          iot: pickConsole(data.consoles, "iot"),
          database: data.database || emptyItem("database"),
        });
      } catch {
        if (!cancelled) setStatus(EMPTY);
      }
    }

    tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return status;
}
