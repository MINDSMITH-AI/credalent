import 'server-only';
import { eraseAccountPrivacyRequests } from '@credalent/candidates/composition';
import type { Tx } from '@credalent/db/client';
import { createCandidateInbox, eraseAccountEmails } from '@credalent/notifications/composition';
import { createCandidateQuestions } from '@credalent/support/composition';
import { lockAccount } from './candidateMutes';

/**
 * Deletes what notifications and support hold for the account (AIV-P2-193, AIV-P2-194), and its export and correct
 * requests with each workspace's correction task (AIV-P5-061), in the deletion's `tx`.
 */
export async function eraseMyNotifications(tx: Tx, userId: string): Promise<void> {
  await lockAccount(tx, userId);
  await createCandidateInbox(tx, userId).erase();
  await createCandidateQuestions(tx, userId).erase();
  await eraseAccountEmails(tx, userId);
  // SAFETY: mutation check: removed this call -> "deleting the account removes its privacy requests, tasks, description and emails" failed
  await eraseAccountPrivacyRequests(tx, userId);
}
