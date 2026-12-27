'use server';

import { log } from '@credalent/observability';
import { identityEmail } from '@/server/candidateAccounts';
import { deleteMine } from '@/server/candidateApplications';
import { getCandidateSessionUserId, signOut } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { closeMyPlus } from '@/server/candidateBilling';
import { sessionEntry } from '@/server/publicEntry';
import { ACCOUNT_DELETED, deleteAccountInput, sameEmail, type DeleteAccountResult } from '../domain/deleteAccount.ts';

/**
 * "Delete my account and data" (AIV-P3-014): the signed-in candidate's own account only, once the typed email is their
 * verified one. Every linked workspace's erasure starts, the account goes, and only then is the candidate session ended
 * and the candidate sent to the confirmation page.
 */
export const deleteMyAccountAndData = sessionEntry(
  "deletes only the signed-in candidate's own account and the data their own workspace links lead to",
  async (input: unknown): Promise<DeleteAccountResult> => {
    candidateSite();
    const parsed = deleteAccountInput.safeParse(input);
    const userId = await getCandidateSessionUserId();
    const verified = userId && (await identityEmail(userId));
    if (!parsed.success || !userId || !verified) return 'failed';
    if (!sameEmail(parsed.data.email, verified)) return 'mismatch';
    try {
      // First, so nobody is charged for an account that is gone: if Stripe cannot stop the renewal, nothing is deleted.
      await closeMyPlus(userId);
      await deleteMine(userId, verified);
      // Again: a payment page opened on another device while the deletion ran would outlive the account.
      await closeMyPlus(userId);
    } catch (error) {
      log.error({ area: 'candidate-delete', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'failed');
      return 'failed';
    }
    // Throws Next's redirect, so it stays outside the try.
    await signOut({ redirectTo: ACCOUNT_DELETED });
    return 'failed';
  },
);
