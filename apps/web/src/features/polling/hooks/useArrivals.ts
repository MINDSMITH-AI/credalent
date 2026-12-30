import { useCallback, useRef, useState } from 'react';

/**
 * How far a bell's number has risen on background reads since the person last looked (AIV-P2-247). The first number
 * read is where counting starts; a read that follows the person's own change (`live` false) moves that start and is
 * never news; a fall is never news.
 */
export function useArrivals() {
  const known = useRef<number | null>(null);
  const [arrived, setArrived] = useState(0);
  const take = useCallback((found: number, live: boolean) => {
    const before = known.current;
    known.current = found;
    if (live && before !== null && found > before) setArrived((n) => n + found - before);
  }, []);
  const onSeen = useCallback(() => setArrived(0), []);
  return { arrived, take, onSeen };
}
