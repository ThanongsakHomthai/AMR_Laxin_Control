import { useEffect, useState } from "react";
import { getHeartbeat } from "@/services/heartbeatService.js";
import { startPoll } from "@/utils/poll.js";

const POLL_MS = 4000;

function emptyItem(source) {
  return { source, online: false, status: "unknown", lastSeenAt: null };
}

const EMPTY = {
  amr: emptyItem("amr"),
  iot: emptyItem("iot"),
  database: emptyItem("database"),
  rcs: emptyItem("rcs"),
};

function pickConsole(consoles, source) {
  return consoles?.find((item) => item.source === source) || emptyItem(source);
}

export function useHeartbeat() {
  const [status, setStatus] = useState(EMPTY);

  useEffect(() => {
    let cancelled = false;
    const stop = startPoll(async () => {
      try {
        const data = await getHeartbeat();
        if (cancelled) return;
        setStatus({
          amr: pickConsole(data.consoles, "amr"),
          iot: pickConsole(data.consoles, "iot"),
          database: data.database || emptyItem("database"),
          rcs: data.rcs || emptyItem("rcs"),
        });
      } catch {
        if (!cancelled) setStatus(EMPTY);
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  return status;
}
