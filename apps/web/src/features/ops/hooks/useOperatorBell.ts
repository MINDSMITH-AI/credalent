import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePending } from '@/features/pending';
import { useArrivals, usePolling } from '@/features/polling';
import type { BellCount, BellPanel, OperatorBellView } from '../domain/bell.ts';
import { openBell, setBellEmail } from '../services/bell.ts';
import { fetchBellCount, onBellChanged } from '../services/bellCount.ts';

/** As often as the recruiter bell. */
export const BELL_POLL_MS = 60_000;

/**
 * The operator bell (AIV-P2-230): the number is read after the page, on every page change, when the window gets the
 * focus back and after an approval; the panel only when it is opened. A failed read keeps the last number: it is never shown as zero.
 * It is also read every minute while the tab is visible, until a read is refused, and a rise is an arrival
 * (AIV-P2-247) unless it is a missing source coming back or the panel is open.
 */
export function useOperatorBell(): OperatorBellView & Pick<ReturnType<typeof useArrivals>, 'arrived' | 'onSeen'> {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState<BellCount | null>(null);
  const [panel, setPanel] = useState<BellPanel | 'error' | null>(null);
  const [emailFailed, setEmailFailed] = useState(false);
  const [emailPending, run] = usePending();
  const latest = useRef(0);
  const { arrived, take, onSeen } = useArrivals();
  const [gone, setGone] = useState(false);
  const partial = useRef(false);
  const looking = useRef(false);
  useEffect(() => {
    looking.current = open;
  }, [open]);

  const readCount = useCallback(async () => {
    const request = ++latest.current;
    const found = await fetchBellCount();
    // An answer that a newer read has overtaken is dropped.
    if (found && found !== 'stop' && request === latest.current) {
      // Not news: a source that could not be read is back, or the open panel lists what came.
      take(found.waiting, !(partial.current && !found.partial) && !looking.current);
      partial.current = found.partial;
      setCount(found);
    }
    return found;
  }, [take]);
  usePolling(
    !gone,
    async () => {
      const refused = (await readCount()) === 'stop';
      if (refused) setGone(true);
      return !refused;
    },
    BELL_POLL_MS,
  );
  useEffect(() => {
    if (pathname) void readCount();
  }, [readCount, pathname]);
  useEffect(() => {
    const again = () => void readCount();
    window.addEventListener('focus', again);
    const stop = onBellChanged(again);
    return () => {
      window.removeEventListener('focus', again);
      stop();
    };
  }, [readCount]);

  const load = async () => {
    setPanel(null);
    setEmailFailed(false);
    const request = ++latest.current;
    const found = await openBell().catch(() => 'error' as const);
    setPanel(found);
    if (found !== 'error' && request === latest.current) {
      take(found.waiting, false);
      partial.current = found.unread.length > 0;
      setCount({ waiting: found.waiting, approvals: found.approvals, partial: partial.current });
    }
    // Opening dropped a number that was still being read.
    if (found === 'error') void readCount();
  };

  return {
    open,
    count,
    arrived,
    onSeen,
    panel,
    emailPending,
    emailFailed,
    onOpenChange(next) {
      setOpen(next);
      if (next) {
        // The panel lists what arrived.
        onSeen();
        void load();
      }
    },
    onRetry: () => void load(),
    onEmail: (on) =>
      run(async () => {
        const { ok } = await setBellEmail(on).catch(() => ({ ok: false }));
        setEmailFailed(!ok);
        if (ok) setPanel((now) => (now && now !== 'error' ? { ...now, email: on } : now));
      }),
  };
}
