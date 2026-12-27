import 'server-only';
// Counting public visits and sign-ups for the business dashboard (AIV-P2-224, ADR-031). A count is a day, an audience and
// a source word. No URL, referrer, address, user agent or identifier is stored or logged, and no cookie is set. A count
// that fails never breaks or delays the page.
import { log } from '@credalent/observability';
import type { Audience } from '@credalent/ops';
import { headers } from 'next/headers';
import type { NextRequest } from 'next/server';
import { audienceOf, fromOwnSite, isBot, sourceOf, visitSchema } from '@/features/ops-business/domain/visit.ts';
import { getBusinessRecords } from './business';
import { pilotMode } from './flags';
import { publicEntry } from './publicEntry';
import { windowLimiter } from './rateLimit';

// shortcut: per address and per replica, and the address is held in memory only; a script that changes address can still
// inflate a count. Move to the edge's rate limit and bot rules when Front Door is set up (#34).
const allow = windowLimiter(10, 60_000);

const failed = (error: unknown) =>
  log.warn({ area: 'visits', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'not counted');

/** The count to wait for after the response, or null when this request is not a visit. */
export const countVisit = publicEntry(
  'counts a public page view as two words from closed lists, no person; limited per address',
  (request: NextRequest): Promise<void> | null => {
    const { headers: sent, method, nextUrl } = request;
    // A person opening a page: not a prefetch, prerender, router fetch or asset.
    if (method !== 'GET' || sent.get('sec-fetch-dest') !== 'document') return null;
    if (/prefetch|prerender/.test(`${sent.get('sec-purpose')} ${sent.get('purpose')}`)) return null;
    const audience = audienceOf(nextUrl.pathname);
    // The candidate site is closed while the pilot runs.
    if (!audience || (audience === 'candidate' && pilotMode()) || isBot(sent.get('user-agent'))) return null;
    const host = sent.get('host') ?? nextUrl.host;
    const utm = nextUrl.searchParams.get('utm_source');
    if (utm === null && fromOwnSite(sent.get('referer'), host)) return null;
    // Behind Azure Container Apps' ingress the last X-Forwarded-For entry is the address the ingress saw.
    const caller = sent.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
    if (!allow(caller, Date.now())) return null;
    const key = visitSchema.safeParse({ audience, source: sourceOf(utm, sent.get('referer'), host) ?? 'other' });
    if (!key.success) return null;
    return Promise.resolve()
      .then(() => getBusinessRecords().count('visits', key.data))
      .catch(failed);
  },
);

/**
 * Counts a sign-up that has just succeeded, from what this request itself carries. A company keeps its source only when
 * one was carried, so an unknown one stays unknown.
 */
export async function countSignUp(audience: Audience, workspaceId?: string): Promise<void> {
  try {
    const sent = await headers();
    const source = sourceOf(null, sent.get('referer'), sent.get('host') ?? '');
    await getBusinessRecords().count('signUps', { audience, source: source ?? 'other' });
    if (workspaceId && source) await getBusinessRecords().setCompanySource(workspaceId, source);
  } catch (error) {
    failed(error);
  }
}
