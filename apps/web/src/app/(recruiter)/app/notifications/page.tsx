import { notFound } from 'next/navigation';
import { loadNotifications } from '@/features/notifications/services/loadNotifications.ts';
import { viewSchema } from '@/features/notifications/domain/notifications.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { getNotificationFeed } from '@/server/notificationFeed';
import { inActiveWorkspace } from '@/server/workspace';
import { screenMetadata } from '../Placeholder.tsx';
import { NotificationsClient } from './NotificationsClient.tsx';

export const generateMetadata = screenMetadata('notifications');

// AIV-P2-181: every member's own list. The address carries the tab and the page only.
export default async function NotificationsRoute({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  await requireScreen('notifications');
  const view = viewSchema.parse(await searchParams);
  // One after the other: both read on the request's own transaction.
  const result = await inActiveWorkspace(async (ctx) => ({
    list: await loadNotifications(ctx, view),
    choices: await getNotificationFeed().choices(ctx),
  }));
  if (!result) notFound();
  return <NotificationsClient {...result.value} tab={view.tab} />;
}
