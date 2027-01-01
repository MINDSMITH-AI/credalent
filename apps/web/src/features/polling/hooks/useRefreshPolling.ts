import { useRouter } from 'next/navigation';
import { useEffect, useRef, useTransition } from 'react';
import { usePolling } from './usePolling.ts';

/**
 * Reads the page's server data again every `ms` while `active`, one refresh at a time (AIV-P1-800): `router.refresh()`
 * returns before its answer, and a second one replaces the first, so a page that takes longer than `ms` to read would never
 * show a new answer. `goOn` gets the count of ticks and ends the loop with `false`.
 */
export function useRefreshPolling(active: boolean, ms: number, goOn: (run: number) => boolean = () => true) {
  const router = useRouter();
  // A refresh inside a transition keeps it pending until the new page is shown.
  const [pending, start] = useTransition();
  const waiting = useRef(false);
  useEffect(() => {
    waiting.current = pending;
  }, [pending]);
  usePolling(
    active,
    (run) => {
      // SAFETY: mutation check: refreshed whatever was pending -> "never replaces" failed
      if (!waiting.current) start(() => router.refresh());
      return goOn(run);
    },
    ms,
  );
}
