import { handleEventGrid, ReportTooEarly } from '@credalent/notifications/composition';
import { log } from '@credalent/observability';
import { z } from 'zod';
import { getDb } from '@/server/db';
import { publicEntry } from '@/server/publicEntry';
import { webhookAllowed, webhookOn } from '@/server/webhookAuth';

// The Event Grid webhook for ACS email delivery reports (AIV-P0-017). Off (404) until a credential is configured, and
// the credential is checked before the body is read (server/webhookAuth.ts). The body names a recipient: it is never
// logged, only the events' own ids and the outcome.
// shortcut: each early report answers 503 until the worker commits, and those retries count toward the web 5xx alert
// (infra/modules/alerts.bicep); leave this route out of that query if the alert gets noisy (AIV-P5-010)

/** The events' ids, for the log line: opaque ids only, anything else is left out. */
const eventIds = (body: unknown): string =>
  (Array.isArray(body) ? body : [])
    .map((event) => z.object({ id: z.string().regex(/^[\w-]{1,64}$/) }).safeParse(event).data?.id)
    .filter(Boolean)
    .join(',');

export const POST = publicEntry(
  'Event Grid delivery reports; refused without the secret header or an Event Grid token',
  async (request: Request): Promise<Response> => {
    if (!webhookOn()) return new Response(null, { status: 404 });
    if (!(await webhookAllowed(request.headers))) return new Response(null, { status: 401 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return new Response(null, { status: 400 });
    }
    try {
      const result = await handleEventGrid(getDb(), body);
      if ('validationResponse' in result) return Response.json(result);
      log.info(
        { area: 'acs-email', 'event.id': eventIds(body), code: String(result.updated) },
        'delivery reports applied',
      );
      return new Response(null, { status: 200 });
    } catch (error) {
      // A body that is not Event Grid's is refused. A report ahead of the worker's commit, or any other failure, gets a
      // 5xx so Event Grid retries (for up to 24 hours).
      if (error instanceof z.ZodError) return new Response(null, { status: 400 });
      if (error instanceof ReportTooEarly) return new Response(null, { status: 503 });
      log.error({ err: error, area: 'acs-email', 'event.id': eventIds(body) }, 'delivery report failed');
      return new Response(null, { status: 500 });
    }
  },
);
