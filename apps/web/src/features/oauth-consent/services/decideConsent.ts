'use server';

import { OAuthError, type AuthorizeRequest, type GrantChoice } from '@credalent/identity';
import { ForbiddenError, WorkspacePausedError } from '@credalent/workspaces';
import type { Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { clientOf } from '@/features/mcp/domain/tools.ts';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';
import { getSessionUserId, signedInRecently } from '@/server/auth';
import { checkAuthorize, getOAuth, oauthServer, paramsOf, startedRecently } from '@/server/oauth';
import { getAudit } from '@/server/operator';
import { sessionEntry } from '@/server/publicEntry';
import { getWorkspaces } from '@/server/workspace';
import { CHOICE_FIELDS, parseGrantChoice } from '../domain/consent.ts';

/**
 * "Allow": the code of a grant bound to the one workspace the person chose (AIV-P1-417), stored with its audit entry
 * `connector.grant_created` in that workspace's transaction, after the membership check there. With no workspace yet
 * the grant is unbound until the first run binds it (`mcpTool`), and there is no workspace to audit in.
 */
async function issue(userId: string, request: AuthorizeRequest, choice: GrantChoice): Promise<string> {
  const { workspaceId, scope } = choice;
  if (!workspaceId) return (await getOAuth().issueCode(userId, request, choice)).code;
  return getWorkspaces().withWorkspace({ userId }, workspaceId, async (ctx) => {
    // AIV-P2-037: no assistant is connected to a suspended workspace, or it would work once reactivated.
    if (ctx.status === 'suspended') throw new WorkspacePausedError(ctx.status);
    const { grantId, code } = await getOAuth().issueCode(userId, request, choice, ctx);
    await getAudit().record(
      { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: userId } },
      {
        action: 'connector.grant_created',
        subject: { type: 'member', id: userId },
        after: { grantId, client: clientOf(request.client_id), scope },
      },
    );
    return code;
  });
}

/**
 * Session only: the grant is the signed-in recruiter's own, for one of their workspaces (checked again on each MCP
 * call, AIV-P1-226). The posted request is checked again in full; "Allow" stores a single-use code for this user and
 * "Cancel" stores nothing. Either way the browser returns to the host's callback with `state` and `iss`.
 */
export const decideConsent = sessionEntry(
  'the signed-in recruiter allows or declines an MCP client acting as themselves; the code is bound to that user',
  async (form: FormData): Promise<void> => {
    const userId = await getSessionUserId();
    // Only the request's own fields: not the button's value, the person's choices or Next.js's action fields ($ACTION_…).
    const request = Object.entries(paramsOf(form)).filter(
      ([name]) => !name.startsWith('$') && name !== 'decision' && !(CHOICE_FIELDS as readonly string[]).includes(name),
    );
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
    // AIV-P1-417: more than 5 minutes after the host started it, the consent page says to start again there.
    if (!startedRecently(Object.fromEntries(request))) redirect(`/oauth/consent${back}` as Route);
    const callback = new URL(checked.redirect_uri);
    if (form.get('decision') === 'allow') {
      const { scope, workspace } = parseGrantChoice(form);
      // A person with workspaces names one of theirs; anything else (none, another's) stores nothing.
      const mine = await getWorkspaces().listMyWorkspaces(userId);
      if (mine.length > 0 && !mine.some((w) => w.id === workspace)) redirect(NO_ACCESS);
      let code;
      try {
        code = await issue(userId, checked, { workspaceId: workspace ?? null, scope });
      } catch (error) {
        if (error instanceof ForbiddenError) redirect(NO_ACCESS);
        throw error;
      }
      callback.searchParams.set('code', code);
    } else callback.searchParams.set('error', 'access_denied');
    if (checked.state !== undefined) callback.searchParams.set('state', checked.state);
    callback.searchParams.set('iss', server.issuer);
    // The host's own callback, one of the allowlisted redirects checked above.
    redirect(callback.toString() as Route);
  },
);
