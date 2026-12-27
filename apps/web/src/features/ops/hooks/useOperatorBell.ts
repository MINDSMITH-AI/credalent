import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePending } from '@/features/pending';
import type { BellCount, BellPanel, OperatorBellView } from '../domain/bell.ts';
import { openBell, setBellEmail } from '../services/bell.ts';
import { fetchBellCount } from '../services/bellCount.ts';

/**
 * The operator bell (AIV-P2-230): the number is read after the page, on every page change and when the window gets the
 * focus back; the panel only when it is opened. A failed read keeps the last number: it is never shown as zero.
 */
export function useOperatorBell(): OperatorBellView {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState<BellCount | null>(null);
  const [panel, setPanel] = useState<BellPanel | 'error' | null>(null);
  const [emailFailed, setEmailFailed] = useState(false);
  const [emailPending, run] = usePending();
  const latest = useRef(0);

  const readCount = useCallback(async () => {
    const request = ++latest.current;
    const found = await fetchBellCount();
    // An answer that a newer read has overtaken is dropped.
    if (found && request === latest.current) setCount(found);
  }, []);
  useEffect(() => {
    if (pathname) void readCount();
  }, [readCount, pathname]);
  useEffect(() => {
    const again = () => void readCount();
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [readCount]);

  const load = async () => {
    setPanel(null);
    setEmailFailed(false);
    const request = ++latest.current;
    const found = await openBell().catch(() => 'error' as const);
    setPanel(found);
    if (found !== 'error' && request === latest.current)
      setCount({ waiting: found.waiting, partial: found.unread.length > 0 });
  };

  return {
    open,
    count,
    panel,
    emailPending,
    emailFailed,
    onOpenChange(next) {
      setOpen(next);
      if (next) void load();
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
