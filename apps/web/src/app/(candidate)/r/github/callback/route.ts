import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { portalPath } from '@credalent/evidence';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { portalAllowed } from '@/features/evidence-portal';
import { portalToken } from '@/features/evidence-portal/domain/portal.ts';
import { getMyRequest } from '@/server/candidateApplications';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { githubSettings, proofCookie } from '@/server/githubProof';
import { getPortal } from '@/server/portal';
import { publicEntry } from '@/server/publicEntry';

// In the candidate group though the URL is /r/…: it reads the candidate session for the signed-in flow (ADR-009).
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
export const GET = publicEntry('github proof callback', async (request: Request) => {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const expired = () => new Response(t('portal.login.expired'), { status: 400, headers });
  if (!(await portalAllowed())) return new Response(t('portal.limited'), { status: 429, headers });
  const settings = githubSettings();
  const query = new URL(request.url).searchParams;
  const state = portalToken.safeParse(query.get('state'));
  if (!settings || !state.success || query.getAll('state').length !== 1 || query.getAll('code').length > 1)
    return expired();
  const browser = await proofCookie(state.data);
  if (!browser) return expired();
  const token = portalToken.safeParse(browser.key).data;
  const id = z.uuid().safeParse(browser.key).data;
  const user = id && (await getCandidateSessionUserId());
  const key = token ?? (id && user && (await getMyRequest(user, id)));
  if (!key) return expired();
  const code = z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,256}$/)
    .safeParse(query.get('code')).data;
  if (query.has('error') ? query.get('error') !== 'access_denied' || query.has('code') : !code) return expired();
  const result = await getPortal().finishGitHubProof(key, state.data, code ?? null, browser.verifier);
  if (result === 'expired') return expired();
  const path = token ? portalPath(token) : `/candidates/me/requests/${id}`;
  const response = NextResponse.redirect(new URL(path, settings.callback), { status: 303, headers });
  if (result !== 'proven')
    response.cookies.set('proof-result', result, {
      httpOnly: true,
      sameSite: 'lax',
      secure: settings.callback.startsWith('https:'),
      path,
      maxAge: 30,
    });
  return response;
});
