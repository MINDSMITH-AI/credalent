import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useArrivals, usePolling } from '@/features/polling';
import { fetchNeedsYou } from '../services/needsYou.ts';

/** As often as the recruiter bell. */
export const NEEDS_YOU_POLL_MS = 60_000;

/**
 * What newly needs the signed-in candidate while a page is open (AIV-P2-247). Counting starts from the number the
 * server drew in the header, which follows the candidate's own changes; a rise a minute's read finds is an arrival,
 * and the page is then read again so the header's bell shows the same number.
 */
export function useNeedsYouArrivals(drawn: number | null) {
  const router = useRouter();
  const [gone, setGone] = useState(false);
  const { arrived, take, onSeen } = useArrivals();
  useEffect(() => {
    if (drawn !== null) take(drawn, false);
  }, [drawn, take]);
  useEffect(() => {
    if (arrived > 0) router.refresh();
  }, [arrived, router]);
  usePolling(
    !gone,
    async () => {
      const found = await fetchNeedsYou();
      if (found === 'stop') setGone(true);
      else if (found !== null) take(found, true);
      return found !== 'stop';
    },
    NEEDS_YOU_POLL_MS,
  );
  return { arrived, onSeen };
}
