import { log } from '@credalent/observability';
import { clientErrorReport } from '../../../features/status-page/domain/errorSurface';
import { env } from '../../../server/env';
import { publicEntry } from '../../../server/publicEntry';
import { windowLimiter } from '../../../server/rateLimit';

// AIV-P1-347: a browser's error page tells the server it crashed. Only the digest and the surface are read, strictly
// (clientErrorReport refuses any other field); the line carries them and the build, never a URL, query or message (AGENTS 1.2).
const allow = windowLimiter(20, 60_000);
const MAX_BYTES = 256;

export const POST = publicEntry(
  'browser error report; a digest and a surface only, strictly validated, rate limited, nothing stored',
  async (request: Request): Promise<Response> => {
    // Behind Azure Container Apps' ingress the last X-Forwarded-For entry is the address the ingress saw.
    const caller = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
    if (!allow(caller, Date.now())) return new Response(null, { status: 429 });
    const text = await request.text();
    if (text.length > MAX_BYTES) return new Response(null, { status: 413 });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return new Response(null, { status: 400 });
    }
    const report = clientErrorReport.safeParse(body);
    if (!report.success) return new Response(null, { status: 400 });
    const { COMMIT_SHA } = env();
    log.error(
      {
        area: 'browser',
        'credalent.error.digest': report.data.digest ?? 'none',
        'credalent.error.surface': report.data.surface,
        'credalent.error.build': /^[0-9a-f]{7,40}$/.test(COMMIT_SHA) ? COMMIT_SHA : 'unknown',
      },
      'browser render error',
    );
    return new Response(null, { status: 204 });
  },
);
