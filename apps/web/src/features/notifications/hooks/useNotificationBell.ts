import { useCallback, useEffect, useRef, useState } from 'react';
import type { NotificationTab } from '@credalent/notifications';
import { useArrivals, usePolling } from '@/features/polling';
import type { BellView, NotificationList } from '../domain/notifications.ts';
import { fetchWaiting, onChange } from '../services/browser.ts';
import * as actions from '../services/notificationActions.ts';
import { useNotificationActions } from './useNotificationActions.ts';

/** No more often than any other poll in the app. */
export const BELL_POLL_MS = 60_000;

/**
 * The top bar's bell (AIV-P2-180): the number is read after the page, then every minute while the tab is visible, when
 * the panel is opened and after a change; the list only while the panel is open. A rise the minute's read finds is an
 * arrival (AIV-P2-247); one that follows the person's own change, such as "Undo", opening the panel or another workspace, is not.
 */
export function useNotificationBell(): BellView & Pick<ReturnType<typeof useArrivals>, 'arrived' | 'onSeen'> {
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState<number | null>(null);
  const [tab, setTab] = useState<NotificationTab>('all');
  const [list, setList] = useState<NotificationList | 'error' | null>(null);
  const [gone, setGone] = useState(false);
  const latest = useRef(0);
  const { arrived, take, onSeen } = useArrivals();
  const counted = useRef<string | null>(null);
  const reads = useRef(0);
  const looking = useRef(false);
  useEffect(() => {
    looking.current = open;
  }, [open]);

  // A failed read keeps the last number: it is never shown as zero.
  const readNumber = useCallback(
    (live = false) => {
      const request = ++reads.current;
      return fetchWaiting().then((found) => {
        if (found === 'stop') setGone(true);
        // An answer that a newer read has overtaken is dropped: it would move where counting starts back.
        else if (found !== null && request === reads.current) {
          // Another workspace (this tab's switch or another's) has its own number, and the open panel lists what came.
          take(found.waiting, live && !looking.current && (counted.current ?? found.workspace) === found.workspace);
          counted.current = found.workspace;
          setWaiting(found.waiting);
        }
        return found !== 'stop';
      });
    },
    [take],
  );

  useEffect(() => {
    void readNumber();
    return onChange(() => void readNumber());
  }, [readNumber]);
  usePolling(!gone, () => readNumber(true), BELL_POLL_MS);

  const load = async (next: NotificationTab) => {
    const request = ++latest.current;
    // A number still being read is older than this list's.
    reads.current++;
    const found = await actions.loadBell(next).catch(() => 'error' as const);
    // A reply to an older tab or an older read is dropped.
    if (request !== latest.current) return;
    setList(found);
    if (found !== 'error') {
      take(found.waiting, false);
      setWaiting(found.waiting);
    }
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
    arrived,
    onSeen,
    tab,
    list,
    onOpenChange(next) {
      setOpen(next);
      if (next) {
        // The panel lists what arrived.
        onSeen();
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
