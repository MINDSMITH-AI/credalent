import { useEffect, useState } from 'react';

/**
 * The time to draw by: the server's until hydration, so both draw the same words, then the browser's clock every half
 * minute. `live` once the browser's clock has taken over.
 */
export function useNow(serverNow: string): { now: Date; live: boolean } {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, []);
  return { now: now ?? new Date(serverNow), live: now !== null };
}
