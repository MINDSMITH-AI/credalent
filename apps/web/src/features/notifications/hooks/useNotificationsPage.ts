import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import type { NotificationTab } from '@credalent/notifications';
import { listHref, type NotificationsPageActions } from '../domain/notifications.ts';
import { useNotificationActions } from './useNotificationActions.ts';

/** The page's rows come from the server; a write reads them again (AGENTS.md 4: one of revalidate or refresh). */
export function useNotificationsPage(): NotificationsPageActions {
  const router = useRouter();
  const act = useNotificationActions(() => router.refresh());
  return {
    ...act,
    // The tab is in the address, and only it and the page (AGENTS.md 1.2).
    onTabChange: (tab: NotificationTab) => router.replace(listHref(tab) as Route, { scroll: false }),
  };
}
