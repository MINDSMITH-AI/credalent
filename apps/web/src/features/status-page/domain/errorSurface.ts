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

/**
 * What the browser tells the server about a crash (AGENTS 1.2): an opaque digest and the surface, nothing else. Strict,
 * so a field added by mistake is refused, never logged. The surface is the route group; no URL, query or message.
 */
export const clientErrorReport = z.strictObject({
  digest: z.string().regex(DIGEST).optional(),
  surface: z.enum(ERROR_SURFACES),
});
export type ClientErrorReport = z.infer<typeof clientErrorReport>;

/** The digest Next gives a server-rendered error; anything not shaped like one is dropped. */
export function errorDigest(error: unknown): string | undefined {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === 'string' && DIGEST.test(digest) ? digest : undefined;
}

/** The crash page's words, static because global-error.tsx has no translation load; kept equal to en.json `errors` by test. */
export const CRASH_STRINGS = { title: 'Something went wrong on our side', reference: 'Reference', retry: 'Try again' };
