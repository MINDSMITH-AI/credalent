import { z } from 'zod';

/** The places an error page shows (AIV-P1-347), and the site-wide fallback; each has its own way on. */
export const ERROR_SURFACES = ['site', 'candidate', 'recruiter', 'client', 'portal', 'ops'] as const;
export type ErrorSurface = (typeof ERROR_SURFACES)[number];

/** Where an error page's second action goes; no link: the visitor is told whom to ask (a client link has no home). */
type ActionKey = 'actionSite' | 'actionCandidate' | 'actionRecruiter' | 'actionClient' | 'actionOps';
export const ERROR_ACTIONS: Record<ErrorSurface, { key: ActionKey; href: string | null }> = {
  site: { key: 'actionSite', href: '/' },
  candidate: { key: 'actionCandidate', href: '/jobs' },
  recruiter: { key: 'actionRecruiter', href: '/app' },
  client: { key: 'actionClient', href: null },
  portal: { key: 'actionSite', href: '/' },
  ops: { key: 'actionOps', href: '/ops' },
};

const DIGEST = /^[A-Za-z0-9]{1,32}$/;
// A route template: lowercase literal segments, or [id] where a segment was a value (an id, token or slug with digits).
const ROUTE = /^\/(?:(?:[a-z][a-z-]*|\[id\])(?:\/(?:[a-z][a-z-]*|\[id\]))*)?$/;

/**
 * The page's route with every segment that is not a plain lowercase word turned into [id], so no id, token, email or
 * query reaches the report (AGENTS 1.2). shortcut: a value that is itself a lowercase word (a job slug) stays; it is
 * public copy, not a person field. Move to the framework's route template if Next exposes it to error boundaries.
 */
export function routeTemplate(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] ?? '';
  const segments = path.split('/').filter(Boolean).slice(0, 8);
  return '/' + segments.map((s) => (/^[a-z][a-z-]*$/.test(s) && s.length <= 40 ? s : '[id]')).join('/');
}

/**
 * What the browser tells the server about a crash (AGENTS 1.2): an opaque digest, the surface and the route template, nothing else. Strict,
 * so a field added by mistake is refused, never logged. The route is a template (routeTemplate); no URL, query or message.
 */
export const clientErrorReport = z.strictObject({
  digest: z.string().regex(DIGEST).optional(),
  surface: z.enum(ERROR_SURFACES),
  route: z.string().max(200).regex(ROUTE),
});
export type ClientErrorReport = z.infer<typeof clientErrorReport>;

/** The digest Next gives a server-rendered error; anything not shaped like one is dropped. */
export function errorDigest(error: unknown): string | undefined {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === 'string' && DIGEST.test(digest) ? digest : undefined;
}

/** The crash page's words, static because global-error.tsx has no translation load; kept equal to en.json `errors` by test. */
export const CRASH_STRINGS = {
  wordmark: 'Credalent',
  title: 'Something went wrong on our side',
  reference: 'Reference',
  retry: 'Try again',
};
