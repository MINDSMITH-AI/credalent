import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { ActionResult, ChoiceInput, NotificationsModel, Tab } from '../domain/notifications.ts';
import { clearNotification, markAllRead, setEmailChoice } from '../services/actions.ts';

/** The list's tabs, clear and undo, mark all and the email switches (AIV-P2-193); each change reloads the page's read. */
export function useNotificationsController(
  services = { clearNotification, markAllRead, setEmailChoice },
): NotificationsModel {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('all');
  const [cleared, setCleared] = useState<string | null>(null);
  const [pending, run] = usePending();
  const [failed, setFailed] = useState(false);
  const act = (action: () => Promise<ActionResult>, done?: () => void) =>
    run(async () => {
      const result = await action().catch(() => 'failed' as const);
      setFailed(result === 'failed');
      if (result === 'failed') return;
      done?.();
      router.refresh();
    });
  return {
    tab,
    setTab,
    pending,
    failed,
    cleared,
    onClear: (id: string) =>
      act(
        () => services.clearNotification(id, false),
        () => setCleared(id),
      ),
    onUndo: () =>
      cleared &&
      act(
        () => services.clearNotification(cleared, true),
        () => setCleared(null),
      ),
    onMarkAll: () => act(() => services.markAllRead()),
    onChoice: (input: ChoiceInput) => act(() => services.setEmailChoice(input)),
  };
}
