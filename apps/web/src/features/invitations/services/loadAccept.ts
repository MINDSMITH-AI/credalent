import 'server-only';
import { getInvitationPage } from '@/server/invitations';
import type { AcceptView } from '../domain/invitation.ts';
import { inviteAllowed } from './limit.ts';

/** The page behind an invitation link (AIV-P2-023). Opening it changes nothing, as mail scanners open links. */
export async function loadAccept(token: string): Promise<AcceptView> {
  if (!(await inviteAllowed())) return { status: 'limited' };
  return getInvitationPage().open(token);
}
