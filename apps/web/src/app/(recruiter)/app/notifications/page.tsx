import { notFound } from 'next/navigation';
import { loadNotifications } from '@/features/notifications/services/loadNotifications.ts';
import { viewSchema } from '@/features/notifications/domain/notifications.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { inActiveWorkspace } from '@/server/workspace';
import { screenMetadata } from '../Placeholder.tsx';
import { NotificationsClient } from './NotificationsClient.tsx';

export const generateMetadata = screenMetadata('notifications');

// AIV-P2-181: every member's own list. The address carries the tab and the page only.
export default async function NotificationsRoute({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  await requireScreen('notifications');
  const view = viewSchema.parse(await searchParams);
  const result = await inActiveWorkspace((ctx) => loadNotifications(ctx, view));
  if (!result) notFound();
  return <NotificationsClient list={result.value} tab={view.tab} />;
}
