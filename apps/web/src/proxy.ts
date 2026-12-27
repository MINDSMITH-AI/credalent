import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import { CANDIDATE_SIGN_IN } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';
import { authConfigured, sessionProxy } from '@/server/auth';
import { candidateAuthConfigured, candidateSessionProxy } from '@/server/candidateAuth';
import { fromEdge } from '@/server/client';
import { contentSecurityPolicy } from '@/server/csp';
import { pilotMode } from '@/server/flags';
import { siteUnavailable, unavailableResponse } from '@/server/maintenance';
import { countVisit } from '@/server/visits';

// The recruiter route group and the operator console (AIV-P2-035) need a recruiter session (AIV-P0-009), and My
// applications a candidate session (AIV-P0-011). Each branch reads only its own side's cookie, so one side's session
// never opens the other's pages. This is the optimistic redirect; the recruiter layout checks the session again on the
// server, and AIV-P0-010 adds workspace and role checks; the console checks the operator list on the server (ADR-012).
// AIV-P1-347: before anything else, a site that is down on purpose or has no database answers every page with the branded 503.
const PROTECTED = /^\/(app|ops|candidates\/me)(\/|$)/;

// The logo routes answer with a sandbox policy of their own (server/logoResponse.ts), and the dev widget harness runs
// its inline script in an iframe that inherits the page's policy.
const OWN_POLICY = /^\/(l\/logo\/|api\/branding\/logo$|share\/[^/]+\/logo$|dev\/mcp-widgets)/;

/** This request's nonce policy (AIV-P1-400), on the request for Next to read and on the response for the browser. */
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  // AIV-P1-402: behind Front Door, only what passed it (the probes are outside the matcher).
  if (!fromEdge(request.headers)) return new Response(null, { status: 403 });
  if (OWN_POLICY.test(request.nextUrl.pathname)) return route(request, event, request.headers);
  const policy = contentSecurityPolicy({
    nonce: Buffer.from(crypto.randomUUID()).toString('base64'),
    blobUrl: process.env['AZURE_STORAGE_BLOB_URL'] ?? '',
    dev: process.env.NODE_ENV === 'development',
  });
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', policy);
  const response = await route(request, event, headers);
  response.headers.set('content-security-policy', policy);
  return response;
}

/** The page's answer; a request let through carries `headers` to the app. */
async function route(request: NextRequest, event: NextFetchEvent, headers: Headers): Promise<Response> {
  const { pathname, search } = request.nextUrl;
  if (await siteUnavailable()) return unavailableResponse(pathname);
  if (!PROTECTED.test(pathname)) {
    // AIV-P2-224: counted after the response; the page and its caching are unchanged.
    const counted = countVisit(request);
    if (counted) event.waitUntil(counted);
    return NextResponse.next({ request: { headers } });
  }
  const candidate = pathname.startsWith('/candidates/');
  // AIV-P2-094: the candidate site is closed while the pilot runs, so no sign-in redirect; an unrouted path renders the
  // standard not-found page with a 404.
  if (candidate && pilotMode()) return NextResponse.rewrite(new URL('/404', request.url), { request: { headers } });
  if (candidate ? candidateAuthConfigured() : authConfigured()) {
    const session = await (candidate ? candidateSessionProxy : sessionProxy)(request, event);
    // Auth.js builds its own pass-through without our request headers: rebuilt, keeping its cookies and headers.
    if (session.headers.get('x-middleware-next') !== '1') return session;
    const pass = NextResponse.next({ request: { headers } });
    session.headers.forEach((value, key) => {
      if (key !== 'x-middleware-next') pass.headers.append(key, value);
    });
    return pass;
  }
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
