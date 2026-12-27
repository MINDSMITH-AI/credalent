// What a public page request may be counted as (AIV-P2-224). Pure: two words from closed lists come out, and the
// address, referrer and user agent that went in are not kept.
import { z } from 'zod';
import { AUDIENCES, SOURCES, type Audience, type Source } from '@credalent/ops';

export const visitSchema = z.strictObject({ audience: z.enum(AUDIENCES), source: z.enum(SOURCES) });

const COMPANY_PAGES = /^\/(|privacy|terms|contact|developers\/api)$/;
// The candidate site's public pages; a signed-in candidate's own pages (/candidates/me) are not visits.
const CANDIDATE_PAGES = /^\/(candidates(\/(cv-check|signup))?|jobs(\/[^/]+(\/apply)?)?)$/;

export const audienceOf = (pathname: string): Audience | null =>
  COMPANY_PAGES.test(pathname) ? 'company' : CANDIDATE_PAGES.test(pathname) ? 'candidate' : null;

// shortcut: a list of the common crawlers and tools by name, so a bot that hides is counted; use the edge's bot rules
// when Front Door is set up (#34).
const BOT =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|curl|wget|python|http-client|axios|node-fetch|monitor|uptime/i;
export const isBot = (userAgent: string | null) => !userAgent || BOT.test(userAgent);

const UTM: Record<string, Source> = {
  recruiter_share: 'recruiter_share',
  search: 'search',
  google: 'search',
  bing: 'search',
  linkedin: 'linkedin',
  customer: 'customer',
  partner: 'partner',
};
const HOSTS: [RegExp, Source][] = [
  [/(^|\.)(linkedin\.com|lnkd\.in)$|^com\.linkedin\.android$/, 'linkedin'],
  [/(^|\.)(google\.[a-z.]{2,6}|bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org)$/, 'search'],
];

/**
 * The source of a request from its `utm_source` or its referrer's host, against the allowlist; anything else is
 * `other`. Null when it carries neither. A referrer on our own host is read for its `utm_source` alone.
 */
export function sourceOf(utm: string | null, referrer: string | null, ownHost: string): Source | null {
  const from = referrer ? URL.parse(referrer) : null;
  const internal = from !== null && from.host === ownHost;
  const named = utm ?? (internal ? from.searchParams.get('utm_source') : null);
  if (named !== null) return Object.hasOwn(UTM, named.toLowerCase()) ? (UTM[named.toLowerCase()] as Source) : 'other';
  if (!from || internal) return null;
  return HOSTS.find(([host]) => host.test(from.hostname))?.[1] ?? 'other';
}

/** Whether the referrer is a page of this site: then the person is already here, and it is no new visit. */
export const fromOwnSite = (referrer: string | null, ownHost: string) =>
  (referrer ? URL.parse(referrer)?.host : undefined) === ownHost;
