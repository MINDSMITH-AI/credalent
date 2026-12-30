import { log } from '@credalent/observability';
import { z } from 'zod';
import { getOutlookNotifications } from '@/server/outlook';
import { publicEntry } from '@/server/publicEntry';
import { readBody } from '@/server/readBody';

// Microsoft Graph's change notifications for a linked Outlook folder (AIV-P2-175, ADR-034 point 8). Graph signs no body:
// the secret `clientState` of the job in the address is the proof. Nothing else in a notification is trusted or logged,
// and it only queues a read by id.

const ids = z.strictObject({ workspaceId: z.uuid(), jobId: z.uuid() });
const notification = z.object({ value: z.array(z.object({ clientState: z.string().max(128) })).max(1000) });
const MAX_BYTES = 256 * 1024;

const status = (code: number) => new Response(null, { status: code });

export const POST = publicEntry(
  "Microsoft's change notifications; refused unless every entry carries the job's own secret clientState",
  async (request: Request, { params }: { params: Promise<{ workspaceId: string; jobId: string }> }) => {
    const notifications = getOutlookNotifications();
    if (!notifications) return status(404);
    // The handshake that creates a subscription: the token back, as text that is never read as a page.
    const token = new URL(request.url).searchParams.get('validationToken');
    if (token !== null)
      return new Response(token.slice(0, 2048), {
        headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' },
      });
    const at = ids.safeParse(await params);
    if (!at.success) return status(404);
    // A route handler has no body limit: this reads no further than the cap, whatever length was declared. The proxy
    // (src/proxy.ts, the Front Door check) has already buffered up to Next's 10 MB before this runs.
    const body = await readBody(request, MAX_BYTES).catch(() => new Uint8Array());
    if (!body) return status(413);
    let parsed;
    try {
      parsed = notification.safeParse(JSON.parse(Buffer.from(body).toString('utf8')));
    } catch {
      return status(400);
    }
    if (!parsed.success) return status(400);
    try {
      const outcome = await notifications.notified(
        at.data.workspaceId,
        at.data.jobId,
        parsed.data.value.map((entry) => entry.clientState),
      );
      return status(outcome === 'accepted' ? 202 : 401);
    } catch (error) {
      // Graph sends it again; the sweep reads the folder either way.
      log.error(
        { area: 'outlook', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'notification failed',
      );
      return status(500);
    }
  },
);
