import 'server-only';
import type { Tx } from '@credalent/db/client';
import { queueAccountEmail } from '@credalent/notifications/composition';
import { getIdentity } from './auth';
import { pilotMode } from './flags';
import { getNotifications } from './notifications';

/**
 * The one email of an answered candidate question (AIV-P2-194), in the reply's transaction: the support console's
 * `onCandidateReply`. A fixed subject and one button, no text of the question or the answer. Nothing where sending is off
 * or the candidate site is closed. Not named `candidate*`: the console wires it, and reads no candidate account (ADR-009).
 */
export async function supportAnswerEmail(tx: Tx, reply: { accountId: string; messageId: string }): Promise<void> {
  // SAFETY: mutation check: this pilot check removed -> "nothing is emailed while the pilot runs" failed
  if (pilotMode()) return;
  const outbound = getNotifications();
  if (!outbound) return;
  const to = (await getIdentity().getUser(reply.accountId, { tx }))?.email;
  if (!to) return;
  await queueAccountEmail(outbound.notifications, tx, {
    template: 'question-answered',
    accountId: reply.accountId,
    to,
    causedBy: reply.messageId,
    link: `${outbound.origin}/candidates/me/notifications`,
  });
}
