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

export const DIGEST = /^[A-Za-z0-9]{1,32}$/;

/**
 * The literal folder names under apps/web/src/app (errorSurface.test.ts walks the tree, so the list cannot drift). Only
 * these may appear in a reported route; any other segment is a value (an id, token or slug) and is never reported.
 */
export const ROUTE_SEGMENTS: ReadonlySet<string> = new Set([
  'account',
  'notifications',
  'acs-email',
  'api',
  'app',
  'applications',
  'support',
  'support-access',
  'v1',
  'apply',
  'approvals',
  'audit',
  'automatic',
  'auth',
  'authorize',
  'billing',
  'branding',
  'calibrate',
  'callback',
  'candidate-auth',
  'candidates',
  'cv-check',
  'client-error',
  'clients',
  'compare',
  'developers',
  'add-from-candidates',
  'competencies',
  'confirm',
  'connector',
  'consent',
  'crash',
  'definition',
  'delete',
  'deleted',
  'description',
  'dev',
  'edit',
  'evaluations',
  'evidence',
  'export',
  'families',
  'features',
  'files',
  'fonts',
  'gallery',
  'help',
  'problems',
  'github',
  'health',
  'i',
  'import',
  'inbox',
  'industry-packs',
  'integrations',
  'interviews',
  'invite',
  'job-types',
  'jobs',
  'l',
  'library',
  'link',
  'live',
  'logo',
  'master-data',
  'mcp',
  'mcp-widgets',
  'me',
  'members',
  'invited',
  'message',
  'moderation',
  'new',
  'no-access',
  'oauth',
  'oauth-authorization-server',
  'oauth-protected-resource',
  'ops',
  'pack',
  'packs',
  'pick',
  'plans',
  'preview',
  'public',
  'quality',
  'r',
  'ranking',
  'ready',
  'reference',
  'regions',
  'register',
  'requests',
  'review',
  'revoke',
  'rounds',
  'rubric',
  'run',
  'settings',
  'share',
  'sheet',
  'sign-in',
  'setup',
  'signup',
  'skills',
  'stage-chart',
  'start',
  't',
  'teams',
  'templates',
  'token',
  'upload',
  'value',
  'versions',
  'webhooks',
  'workspaces',
]);

/**
 * The page's route with every segment that is not one of the app's own route names turned into [id], so no id, token,
 * slug, email or query reaches the report (AGENTS 1.2). shortcut: a value that happens to equal a route name stays; it
 * is public copy, not a person field. Move to the framework's route template if Next exposes it to error boundaries.
 */
export function routeTemplate(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] ?? '';
  const segments = path.split('/').filter(Boolean).slice(0, 8);
  return '/' + segments.map((s) => (ROUTE_SEGMENTS.has(s) ? s : '[id]')).join('/');
}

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
