import { getNotificationFeed } from '@/server/notificationFeed';
import { inActiveWorkspace } from '@/server/workspace';

// AIV-P2-180: the bell's number, polled while a tab is visible. The member's own count, a number and nothing else.
// Outside the proxy's protected paths on purpose: reading it does not count as activity on the session (AIV-P1-398).
export async function GET(): Promise<Response> {
  const result = await inActiveWorkspace((ctx) => getNotificationFeed().count(ctx));
  if (!result) return Response.json({ error: 'forbidden' }, { status: 403 });
  return Response.json({ waiting: result.value }, { headers: { 'cache-control': 'private, no-store' } });
}
