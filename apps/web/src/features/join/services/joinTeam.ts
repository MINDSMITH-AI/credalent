'use server';

import { log } from '@credalent/observability';
import { OperatorError } from '@credalent/ops';
import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { invitationToken, inviteQuery } from '@/features/members/domain/accept.ts';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';
import { getIdentity, getSessionUserId, sessionProof } from '@/server/auth';
import { getTeamInvitations } from '@/server/operatorTeam';
import { sessionEntry } from '@/server/publicEntry';
import { TEAM_INVITE, type JoinTeamState } from '../domain/join.ts';

/**
 * "Join the team" on an operator invitation link (AIV-P2-202): session only, since the person is not an operator yet.
 * The signed-in user's verified email (from identity, never the form) must be the invited one, and their sign-in must
 * have proven a second factor (from the session, never the form); the ops module then adds them with the invited role,
 * uses the link up and audits it, in one transaction. It grants nothing in any workspace. Another address, a used,
 * expired or taken-back link all answer "no longer valid": the page tells a stranger nothing about the invitation.
 */
export const joinTeam = sessionEntry(
  "joins the operator team that invited the signed-in user's verified email; needs a second factor proven at sign-in",
  async (_previous: JoinTeamState, form: FormData): Promise<JoinTeamState> => {
    const token = invitationToken.safeParse(form.get('token'));
    if (!token.success) return { error: 'invalid' };
    const userId = await getSessionUserId();
    if (!userId) redirect(signInPath(TEAM_INVITE, inviteQuery(token.data)) as Route);
    const [user, proof] = await Promise.all([getIdentity().getUser(userId), sessionProof()]);
    if (!user) return { error: 'invalid' };
    const mfaAt = typeof proof?.mfaAt === 'number' ? new Date(proof.mfaAt * 1000) : null;
    try {
      await getTeamInvitations().acceptInvitation({ userId, email: user.email, mfaAt }, token.data);
    } catch (error) {
      if (error instanceof OperatorError) return { error: error.code === 'second_factor' ? 'secondFactor' : 'invalid' };
      // The name only: an error can quote the address (AGENTS.md 1.2).
      log.error({ area: 'ops-join', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'join failed');
      return { error: 'failed' };
    }
    // The console asks a session signed in before the person was an operator to sign in again (operator.ts).
    redirect('/ops');
  },
);
