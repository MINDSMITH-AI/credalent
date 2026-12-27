import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import { CANDIDATE_SIGN_IN } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';
import { authConfigured, sessionProxy } from '@/server/auth';
import { candidateAuthConfigured, candidateSessionProxy } from '@/server/candidateAuth';
import { pilotMode } from '@/server/flags';
import { siteUnavailable, unavailableResponse } from '@/server/maintenance';
import { countVisit } from '@/server/visits';

// The recruiter route group and the operator console (AIV-P2-035) need a recruiter session (AIV-P0-009), and My
// applications a candidate session (AIV-P0-011). Each branch reads only its own side's cookie, so one side's session
// never opens the other's pages. This is the optimistic redirect; the recruiter layout checks the session again on the
// server, and AIV-P0-010 adds workspace and role checks; the console checks the operator list on the server (ADR-012).
// AIV-P1-347: before anything else, a site that is down on purpose or has no database answers every page with the branded 503.
const PROTECTED = /^\/(app|ops|candidates\/me)(\/|$)/;

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname, search } = request.nextUrl;
  if (await siteUnavailable()) return unavailableResponse(pathname);
  if (!PROTECTED.test(pathname)) {
    // AIV-P2-224: counted after the response; the page and its caching are unchanged.
    const counted = countVisit(request);
    if (counted) event.waitUntil(counted);
    return NextResponse.next();
  }
  const candidate = pathname.startsWith('/candidates/');
  // AIV-P2-094: the candidate site is closed while the pilot runs, so no sign-in redirect; an unrouted path renders the
  // standard not-found page with a 404.
  if (candidate && pilotMode()) return NextResponse.rewrite(new URL('/404', request.url));
  if (candidate ? candidateAuthConfigured() : authConfigured())
    return (candidate ? candidateSessionProxy : sessionProxy)(request, event);
  // No settings for that side: no session can exist, so every protected page goes to its sign-in (fails closed).
  return NextResponse.redirect(
    new URL(signInPath(pathname, search, candidate ? CANDIDATE_SIGN_IN : undefined), request.url),
  );
}

// Every page, but not the probes (the platform needs their real answer), Next's assets or the brand files, nor the
// inbound API (AIV-P2-172): the proxy would buffer its upload and cut it at Next's own limit.
export const config = {
  matcher: ['/((?!api/health(?:/|$)|api/ready(?:/|$)|api/v1/|_next/|brand/|icon\\.png$|favicon\\.ico$).*)'],
};
