// Candidate sign-in rules (AIV-P0-011). Pure: no React, no I/O (ADR-003).

export const CANDIDATE_SIGN_IN = '/candidates/sign-in';
/** Where a signed-in candidate lands: My applications. */
export const CANDIDATE_HOME = '/candidates/me';

/** Characters as given, before URL encoding: longer than any candidate page's address, so a crafted one is not parsed. */
const NEXT_MAX = 2048;
const PROBE = 'http://credalent.invalid';

/**
 * Same-origin candidate pages only, `/candidates`, the public `/jobs` and the pages under them: anything else (another
 * origin, `//host`, a scheme, the recruiter app, a non-string, an over-long address) becomes My applications. The URL parser decides the
 * origin and removes dot segments before the path is checked.
 */
export function candidateSafeNext(value: unknown): string {
  if (typeof value !== 'string' || value.length > NEXT_MAX || !value.startsWith('/')) return CANDIDATE_HOME;
  const url = URL.parse(value, PROBE);
  const path = url?.origin === PROBE ? `${url.pathname}${url.search}${url.hash}` : CANDIDATE_HOME;
  return /^\/(?:candidates|jobs)(?:[/?#]|$)/.test(path) ? path : CANDIDATE_HOME;
}

/** Candidate sign-in, remembering where to go after it; the plain address when that is My applications. */
export const signInHref = (next: string) =>
  next === CANDIDATE_HOME ? CANDIDATE_SIGN_IN : (`${CANDIDATE_SIGN_IN}?next=${encodeURIComponent(next)}` as const);
