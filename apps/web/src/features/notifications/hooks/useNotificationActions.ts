import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { NotificationActions } from '../domain/notifications.ts';
import { announceChange } from '../services/browser.ts';
import * as actions from '../services/notificationActions.ts';

/** The bell's and the page's writes. `reload` reads the open list again; the bell's number follows either way. */
export function useNotificationActions(reload: () => unknown): NotificationActions & { reset(): void } {
  const [busy, run] = usePending();
  const [failed, setFailed] = useState(false);
  const [clearedId, setClearedId] = useState<string | null>(null);

  const write = (work: () => Promise<void>, done: () => void = () => {}) =>
    void run(async () => {
      setFailed(false);
      try {
        await work();
        done();
      } catch {
        setFailed(true);
      }
      announceChange();
      await reload();
    });

  return {
    busy,
    /** The panel was opened again: what the last change said is over. */
    reset() {
      setFailed(false);
      setClearedId(null);
    },
    failed,
    cleared: clearedId !== null,
    onOpen: (id) => void actions.markNotificationSeen(id).then(announceChange, () => {}),
    onClear: (id) =>
      write(
        () => actions.clearNotification(id),
        () => setClearedId(id),
      ),
    onUndo: () =>
      write(
        () => actions.undoClearNotification(clearedId),
        () => setClearedId(null),
      ),
    onMarkAll: () => write(() => actions.markAllNotificationsRead()),
  };
}
