import 'server-only';
import NextAuth from 'next-auth';
import { cookies } from 'next/headers';
import type { NextFetchEvent, NextRequest } from 'next/server';
import { CANDIDATE_SIGN_IN, candidateSafeNext } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { authConfig, browserSessionCookie, pkceCookie, type SignInSide } from './auth';
import { env } from './env';

// Candidate sign-in (AIV-P0-011, ADR-009): the same External ID tenant as recruiters, through the candidate app
// registration and user flow, on a separate session. The same identity user (one per verified email) signs in on both
// sides, but neither side ever reads the other's cookie, and nothing here is exposed to recruiter-side code.

// Each side's flow cookies (state, PKCE, nonce, callback URL) carry its own prefix (AIV-P1-396), so a recruiter and a
// candidate sign-in started at once in one browser both complete.
export const CANDIDATE_SIDE: SignInSide = {
  cookie: '__Host-credalent-candidate',
  flowCookies: 'credalent-flow-candidate',
  basePath: '/api/candidate-auth',
  signInPage: CANDIDATE_SIGN_IN,
};

export const candidateAuthConfigured = (): boolean => env().candidateAuth !== null;

const candidateAuth = NextAuth((request) => {
  const settings = env().candidateAuth;
  // Callers check candidateAuthConfigured() first; reaching here without settings is a bug, not a user error.
  if (!settings) throw new Error('Candidate sign-in is not configured.');
  // Never "Keep me signed in": that choice (and its cookie) belongs to the recruiter sign-in; candidates get 8 hours from sign-in.
  return authConfig(settings, false, CANDIDATE_SIDE, request?.cookies.get(pkceCookie(CANDIDATE_SIDE))?.value);
});

export const { auth, signIn, signOut } = candidateAuth;

const candidateSecret = () => env().candidateAuth?.secret ?? [];

/** The Auth.js endpoints; a candidate never ticks "Keep me signed in", so the session cookie is undated (AIV-P1-399). */
export const handlers = {
  GET: async (request: NextRequest) =>
    browserSessionCookie(await candidateAuth.handlers.GET(request), CANDIDATE_SIDE, candidateSecret()),
  POST: async (request: NextRequest) =>
    browserSessionCookie(await candidateAuth.handlers.POST(request), CANDIDATE_SIDE, candidateSecret()),
};

/** The proxy form of `auth` for `/candidates/me`: no candidate session goes to the candidate sign-in (8 hours from sign-in). */
export const candidateSessionProxy = async (request: NextRequest, event: NextFetchEvent): Promise<Response> =>
  browserSessionCookie(
    // next-auth's overloads do not type the (request, event) middleware call it supports at runtime.
    await (auth as unknown as (request: NextRequest, event: NextFetchEvent) => Promise<Response>)(request, event),
    CANDIDATE_SIDE,
    candidateSecret(),
  );

/**
 * The signed-in candidate's identity user id, or null. Read only by candidate pages, never by recruiter code; the recruiter
 * sign-in page checks only that it is not null, to tell a candidate they are on the recruiter door (AIV-P1-348 D-19).
 */
export async function getCandidateSessionUserId(): Promise<string | null> {
  if (!candidateAuthConfigured()) return null;
  return (await auth())?.user?.id || null;
}

/**
 * Where the sign-in that just failed was going, so trying again still ends there: Auth.js comes back with only `?error=`
 * and keeps the return address in its own cookie. Sanitised like any `next`: the browser can write the cookie.
 */
export async function failedSignInNext(): Promise<string> {
  const jar = await cookies();
  const url = URL.parse(jar.get(`__Secure-${CANDIDATE_SIDE.flowCookies}.callback-url`)?.value ?? '');
  return candidateSafeNext(url && `${url.pathname}${url.search}`);
}
