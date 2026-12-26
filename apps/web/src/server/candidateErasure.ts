import 'server-only';
import { withCandidateAccount } from '@credalent/db/with-workspace';
import { createCandidateInbox, eraseAccountEmails } from '@credalent/notifications/composition';
import { createCandidateQuestions } from '@credalent/support/composition';
import { getDb } from './db';

/** Deletes what notifications and support hold for the account (AIV-P2-193, AIV-P2-194), in its own transaction. */
export const eraseMyNotifications = (userId: string): Promise<void> =>
  withCandidateAccount(getDb(), userId, async (tx) => {
    await createCandidateInbox(tx, userId).erase();
    await createCandidateQuestions(tx, userId).erase();
    await eraseAccountEmails(tx, userId);
  });
