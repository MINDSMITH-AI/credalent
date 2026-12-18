import 'server-only';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { portalPath, type PortalKey } from '@credalent/evidence';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { portalAllowed } from '@/features/evidence-portal';
import { portalToken } from '@/features/evidence-portal/domain/portal.ts';
import { githubSettings, proofCookie } from './githubProof';
import { getPortal } from './portal';

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

/** Both callbacks: the emailed link's, and the signed-in candidate's, who alone resolves a request id. */
export async function finishGitHubCallback(
  request: Request,
  resolveMine: (requestId: string) => Promise<PortalKey | null>,
) {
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
  const key = token ?? (id ? await resolveMine(id) : null);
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
}
