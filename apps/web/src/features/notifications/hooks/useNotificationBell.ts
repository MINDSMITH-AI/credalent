import { useCallback, useEffect, useRef, useState } from 'react';
import type { NotificationTab } from '@credalent/notifications';
import { usePolling } from '@/features/polling';
import type { BellView, NotificationList } from '../domain/notifications.ts';
import { fetchWaiting, onChange } from '../services/browser.ts';
import * as actions from '../services/notificationActions.ts';
import { useNotificationActions } from './useNotificationActions.ts';

/** No more often than any other poll in the app. */
export const BELL_POLL_MS = 60_000;

/**
 * The top bar's bell (AIV-P2-180): the number is read after the page, then every minute while the tab is visible, when
 * the panel is opened and after a change; the list only while the panel is open.
 */
export function useNotificationBell(): BellView {
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState<number | null>(null);
  const [tab, setTab] = useState<NotificationTab>('all');
  const [list, setList] = useState<NotificationList | 'error' | null>(null);
  const [gone, setGone] = useState(false);
  const latest = useRef(0);

  // A failed read keeps the last number: it is never shown as zero.
  const readNumber = useCallback(
    () =>
      fetchWaiting().then((found) => {
        if (found === 'stop') setGone(true);
        else if (found !== null) setWaiting(found);
        return found !== 'stop';
      }),
    [],
  );

  useEffect(() => {
    void readNumber();
    return onChange(() => void readNumber());
  }, [readNumber]);
  usePolling(!gone, readNumber, BELL_POLL_MS);

  const load = async (next: NotificationTab) => {
    const request = ++latest.current;
    const found = await actions.loadBell(next).catch(() => 'error' as const);
    // A reply to an older tab or an older read is dropped.
    if (request !== latest.current) return;
    setList(found);
    if (found !== 'error') setWaiting(found.waiting);
  };
  const act = useNotificationActions(() => load(tab));

  return {
    ...act,
    // The panel would cover the place just opened.
    onOpen(id) {
      setOpen(false);
      act.onOpen(id);
    },
    open,
    waiting,
    tab,
    list,
    onOpenChange(next) {
      setOpen(next);
      if (next) {
        act.reset();
        setList(null);
        setTab('all');
        void load('all');
      }
    },
    onTabChange(next) {
      setTab(next);
      setList(null);
      void load(next);
    },
    onRetry() {
      setList(null);
      void load(tab);
    },
  };
}
