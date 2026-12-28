import { z } from 'zod';
import { SHOWS } from './calendar.ts';
import { FiltersSchema, JOB_TABS, parseFilters, TABS } from './filters.ts';
import { VIEWS } from './interviews.ts';

// AIV-P1-710: where a scorecard or live page (and, from the Inbox, a candidate profile) was opened from. A typed allowlist, never a return URL: opaque ids and
// fixed keys only, so a name, search text or an address cannot ride in it (AGENTS.md 1.2). It lives in the URL as
// `?from=`, so every tab has its own, and the server checks it against the interview it opens (resolveOrigin).
const id = z.uuid();
const Origin = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('job'),
    jobId: id,
    view: z.enum(VIEWS).optional(),
    tab: z.enum(JOB_TABS).optional(),
    // Its filters, ids and fixed values only; the job is `jobId`, so it has no job filter.
    ...FiltersSchema.omit({ job: true }).shape,
  }),
  z.strictObject({
    kind: z.literal('interviews'),
    show: z.enum(SHOWS).optional(),
    date: z.iso.date().optional(),
    view: z.enum(VIEWS).optional(),
    // AIV-P1-713: the list's tab and its filters, ids and fixed values only. The candidate search is never in here.
    tab: z.enum(TABS).optional(),
    ...FiltersSchema.shape,
  }),
  z.strictObject({ kind: z.literal('candidate'), personId: id }),
  // AIV-P1-E23: a candidate profile opened from the Inbox, so its breadcrumb leads back there. A fixed key, no ids.
  // shortcut: the Inbox's view (`?view=`) is not in it, so the way back opens "Everyone"; add it as an enum if that costs people their place.
  z.strictObject({ kind: z.literal('inbox') }),
]);
export type Origin = z.infer<typeof Origin>;

/** A token is at most this long; anything longer is ignored. */
const MAX = 400;

export const FROM = 'from';

export function encodeOrigin(origin: Origin): string {
  return btoa(JSON.stringify(origin)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** The origin a token holds, or null for anything that is not exactly one (bad base64, shape, extra key, too long). */
export function parseOrigin(token: unknown): Origin | null {
  if (typeof token !== 'string' || token.length > MAX || !/^[\w-]+$/.test(token)) return null;
  try {
    const padded = token.replaceAll('-', '+').replaceAll('_', '/');
    const parsed = Origin.safeParse(JSON.parse(atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='))));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The origin of the page a member is on, from its path and query; null where no scorecard link carries one. */
export function originOfPage(pathname: string, params: { get(name: string): string | null }): Origin | null {
  const job = /^\/app\/jobs\/([^/]+)\/interviews$/.exec(pathname);
  if (job) return viewOf(job[1] ?? '', params);
  if (pathname === '/app/interviews') {
    return keepValid(
      { kind: 'interviews' },
      {
        ...clean({
          show: params.get('show'),
          date: params.get('date'),
          view: params.get('view'),
          tab: params.get('tab'),
        }),
        ...parseFilters(params),
      },
    );
  }
  const person = /^\/app\/candidates\/([^/]+)$/.exec(pathname);
  if (person) {
    const parsed = Origin.safeParse({ kind: 'candidate', personId: person[1] });
    return parsed.success ? parsed.data : null;
  }
  return null;
}

const clean = (values: Record<string, string | null>) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));

/** `base` with each of `values` that is valid for it: one bad value drops that key only, never the whole origin. */
function keepValid(base: Record<string, unknown>, values: Record<string, unknown>): Origin | null {
  let kept = base;
  for (const [key, value] of Object.entries(values)) {
    if (Origin.safeParse({ ...kept, [key]: value }).success) kept = { ...kept, [key]: value };
  }
  const parsed = Origin.safeParse(kept);
  return parsed.success ? parsed.data : null;
}

function viewOf(jobId: string, params: { get(name: string): string | null }): Origin | null {
  return keepValid(
    { kind: 'job', jobId },
    { ...clean({ view: params.get('view'), tab: params.get('tab') }), ...parseFilters(params) },
  );
}

/** The scorecard or live path with its origin; the path unchanged with none. */
export const withOrigin = (path: string, origin: Origin | string | null | undefined) =>
  origin ? `${path}?${FROM}=${typeof origin === 'string' ? origin : encodeOrigin(origin)}` : path;

/** The sidebar section an origin keeps highlighted, or null for the page's own. */
export const navOf = (origin: Origin | null): 'jobs' | 'candidates' | 'inbox' | null =>
  origin?.kind === 'job'
    ? 'jobs'
    : origin?.kind === 'candidate'
      ? 'candidates'
      : origin?.kind === 'inbox'
        ? 'inbox'
        : null;

/** One step of a breadcrumb: the label is looked up where it is drawn (a job's or a person's name is the page's own). */
export type TrailStep = { label: 'jobs' | 'job' | 'interviews' | 'candidates' | 'candidate'; href: string };
export type Trail = {
  /** The steps above the page, nearest the root first. */
  steps: TrailStep[];
  /** Where "Save and close" and the back links go. */
  back: string;
  nav: 'jobs' | 'interviews' | 'candidates';
  /** The origin named a job or person this interview is not of, so the plain Interviews list stands in. */
  fallback: boolean;
};

const INTERVIEWS = '/app/interviews';
/** Interviews with "That job is no longer available to you.": where a scorecard whose job the member lost closes to. */
export const JOB_GONE = `${INTERVIEWS}?gone=job`;
export const PLAIN_TRAIL: Trail = {
  steps: [{ label: 'interviews', href: INTERVIEWS }],
  back: INTERVIEWS,
  nav: 'interviews',
  fallback: false,
};

const query = (values: Record<string, string | undefined>) => {
  const search = new URLSearchParams(Object.entries(values).filter((e): e is [string, string] => e[1] !== undefined));
  return search.size ? `?${search}` : '';
};

/**
 * Where the page opened from `origin` leads back to (AIV-P1-710). Checked against the interview the server has just
 * loaded for this member, so an origin names only the job and person this interview is of; anything else, and no
 * origin at all, is the plain Interviews list. The links come from here, never from the URL.
 */
export function resolveOrigin(
  origin: Origin | null,
  interview: { jobId: string; candidateId: string; profileHref: string },
): Trail {
  // No scorecard link carries the Inbox: it is the candidate profile's origin only.
  if (!origin || origin.kind === 'inbox') return PLAIN_TRAIL;
  if (origin.kind === 'interviews') {
    const { show, date, view, tab, job, interviewer, round, status } = origin;
    const back = `${INTERVIEWS}${query({ show, date, view, tab, job, interviewer, round: round?.toString(), status })}`;
    return { ...PLAIN_TRAIL, steps: [{ label: 'interviews', href: back }], back };
  }
  if (origin.kind === 'job') {
    if (origin.jobId !== interview.jobId) return { ...PLAIN_TRAIL, fallback: true };
    const { view, tab, interviewer, round, status } = origin;
    const back = `/app/jobs/${origin.jobId}/interviews${query({ view, tab, interviewer, round: round?.toString(), status })}`;
    return {
      steps: [
        { label: 'jobs', href: '/app/jobs' },
        { label: 'job', href: `/app/jobs/${origin.jobId}/candidates` },
        { label: 'interviews', href: back },
      ],
      back,
      nav: 'jobs',
      fallback: false,
    };
  }
  if (origin.personId !== interview.candidateId) return { ...PLAIN_TRAIL, fallback: true };
  return {
    steps: [
      { label: 'candidates', href: '/app/candidates' },
      { label: 'candidate', href: interview.profileHref },
    ],
    back: interview.profileHref,
    nav: 'candidates',
    fallback: false,
  };
}
