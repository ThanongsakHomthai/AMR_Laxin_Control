export function startPoll(tick, intervalMs) {
  let cancelled = false;
  let inflight = false;

  async function run() {
    if (cancelled || inflight || document.hidden) return;
    inflight = true;
    try {
      await tick();
    } catch {
      /* caller handles errors inside tick */
    } finally {
      inflight = false;
    }
  }

  function onVisibility() {
    if (!document.hidden) run();
  }

  run();
  const timer = setInterval(run, Math.max(250, Number(intervalMs) || 1000));
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    cancelled = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
