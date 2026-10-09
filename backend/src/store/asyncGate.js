/** Share one in-flight call. Later callers wait for the same result. */
export function createSingleFlight() {
  let inflight = null;
  return function singleFlight(fn) {
    if (!inflight) {
      inflight = Promise.resolve()
        .then(fn)
        .finally(() => {
          inflight = null;
        });
    }
    return inflight;
  };
}

/** Run async work one at a time. A failure does not block the next caller. */
export function createGate() {
  let tail = Promise.resolve();
  return function gate(fn) {
    const run = tail.then(() => fn());
    tail = run.then(
      () => {},
      () => {}
    );
    return run;
  };
}
