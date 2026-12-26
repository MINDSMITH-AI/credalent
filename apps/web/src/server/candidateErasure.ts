import 'server-only';
import type { Tx } from '@credalent/db/client';
import { createCandidateInbox, eraseAccountEmails } from '@credalent/notifications/composition';
import { createCandidateQuestions } from '@credalent/support/composition';
import { lockAccount } from './candidateMutes';

/** Deletes what notifications and support hold for the account (AIV-P2-193, AIV-P2-194), in the deletion's `tx`. */
export async function eraseMyNotifications(tx: Tx, userId: string): Promise<void> {
  await lockAccount(tx, userId);
  await createCandidateInbox(tx, userId).erase();
  await createCandidateQuestions(tx, userId).erase();
  await eraseAccountEmails(tx, userId);
}
