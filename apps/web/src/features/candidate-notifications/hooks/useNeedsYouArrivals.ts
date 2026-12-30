import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useArrivals, usePolling } from '@/features/polling';
import { fetchNeedsYou } from '../services/needsYou.ts';

/** As often as the recruiter bell. */
export const NEEDS_YOU_POLL_MS = 60_000;

/**
 * What newly needs the signed-in candidate while a page is open (AIV-P2-247). Counting starts from the number the
 * server drew in the header, which follows the candidate's own changes; a rise a minute's read finds is an arrival.
 * Whenever a read differs from the header's number the page is read again, so the bell shows the same.
 */
export function useNeedsYouArrivals(drawn: number | null) {
  const router = useRouter();
  const [gone, setGone] = useState(false);
  const { arrived, take, onSeen } = useArrivals();
  const shown = useRef(drawn);
  useEffect(() => {
    shown.current = drawn;
    if (drawn !== null) take(drawn, false);
  }, [drawn, take]);
  usePolling(
    !gone,
    async () => {
      const before = shown.current;
      const found = await fetchNeedsYou();
      if (found === 'stop') setGone(true);
      // The header was drawn again while this was read: its number is the newer one.
      else if (found !== null && before === shown.current) {
        take(found, true);
        if (found !== shown.current) router.refresh();
        shown.current = found;
      }
      return found !== 'stop';
    },
    NEEDS_YOU_POLL_MS,
  );
  return { arrived, onSeen };
}
