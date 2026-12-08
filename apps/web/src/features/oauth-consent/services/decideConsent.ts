'use server';

import { OAuthError } from '@credalent/identity';
import type { Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';
import { getSessionUserId, signedInRecently } from '@/server/auth';
import { checkAuthorize, getOAuth, oauthServer, paramsOf } from '@/server/oauth';
import { sessionEntry } from '@/server/publicEntry';

/**
 * Session only: the grant is the signed-in recruiter's own, before any workspace is chosen (workspaces are checked on
 * each MCP call, AIV-P1-226). The posted request is checked again in full; "Allow" stores a single-use code for this
 * user and "Cancel" stores nothing. Either way the browser returns to the host's callback with `state` and `iss`.
 */
export const decideConsent = sessionEntry(
  'the signed-in recruiter allows or declines an MCP client acting as themselves; the code is bound to that user',
  async (form: FormData): Promise<void> => {
    const userId = await getSessionUserId();
    // Only the request's own fields: not the button's value or Next.js's action fields ($ACTION_…).
    const request = Object.entries(paramsOf(form)).filter(([name]) => !name.startsWith('$') && name !== 'decision');
    const back = `?${new URLSearchParams(request)}`;
    // A session that ended between the page and the post signs in again and comes back to the same request.
    if (!userId) redirect(signInPath('/oauth/consent', back) as Route);
    // AIV-P1-398: no code for a sign-in older than 10 minutes; signing in again comes back to the same request.
    if (!(await signedInRecently())) redirect(signInPath('/oauth/consent', back, undefined, 'sign_in_again') as Route);
    const server = oauthServer();
    if (!server) notFound();
    let checked;
    try {
      checked = await checkAuthorize(paramsOf(form), server);
    } catch (error) {
      // A redirect, not forbidden(): a form action's rejection never shows the 403 page (AIV-P1-301).
      if (error instanceof OAuthError) redirect(NO_ACCESS);
      throw error;
    }
    const callback = new URL(checked.redirect_uri);
    if (form.get('decision') === 'allow')
      callback.searchParams.set('code', await getOAuth().issueCode(userId, checked));
    else callback.searchParams.set('error', 'access_denied');
    if (checked.state !== undefined) callback.searchParams.set('state', checked.state);
    callback.searchParams.set('iss', server.issuer);
    // The host's own callback, one of the allowlisted redirects checked above.
    redirect(callback.toString() as Route);
  },
);
