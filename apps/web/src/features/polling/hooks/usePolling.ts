import { useEffect, useRef } from 'react';

/**
 * Runs `work` every `ms` while `active` (AIV-P1-732). A hidden tab runs nothing and catches up once when it is shown
 * again; a run still pending is never joined by a second; a throw is tried again on the next tick. `work` gets the
 * count of runs since `active` turned on; returning `false` ends the loop until it turns on again.
 */
export function usePolling(active: boolean, work: (run: number) => unknown, ms: number) {
  const latest = useRef(work);
  useEffect(() => {
    latest.current = work;
  });
  useEffect(() => {
    if (!active) return;
    let running = false;
    let runs = 0;
    const stop = () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
    const settle = (result: unknown) => {
      running = false;
      if (result === false) stop();
    };
    function run() {
      if (running || document.hidden) return;
      running = true;
      try {
        const result = latest.current(++runs);
        if (result instanceof Promise) result.then(settle, () => settle(undefined));
        else settle(result);
      } catch {
        settle(undefined);
      }
    }
    const timer = setInterval(run, ms);
    document.addEventListener('visibilitychange', run);
    return stop;
  }, [active, ms]);
}
