import { useEffect, useRef, useState } from "react";

// Calls "load" now and then every "ms" while "active" is true.
// A call that is still running is not started twice.
// A new "resetKey" calls "load" again at once (for example a new id in the address).
export function usePolling(load, ms, active = true, resetKey = "") {
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    let stopped = false;
    let busy = false;
    const tick = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        await loadRef.current();
      } finally {
        busy = false;
      }
    };
    tick();
    if (!active) return () => {
      stopped = true;
    };
    const timer = setInterval(tick, ms);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [ms, active, resetKey]);
}

// The current time in ms, updated every "ms". For durations that tick.
export function useNow(ms = 1000, active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms, active]);
  return now;
}
