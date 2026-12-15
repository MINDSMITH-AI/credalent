'use server';

import { log } from '@credalent/observability';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { withdrawMine } from '@/server/candidateApplications';
import { candidateSite } from '@/server/flags';
import { sessionEntry } from '@/server/publicEntry';
import { withdrawInput, type WithdrawResult } from '../domain/withdraw.ts';

/** "Withdraw" in the dialog (AIV-P3-014): only one of the signed-in candidate's own applications is ever withdrawn. */
export const withdrawApplication = sessionEntry(
  "withdraws only an application the signed-in candidate's own workspace links lead to",
  async (applicationId: unknown): Promise<WithdrawResult> => {
    candidateSite();
    const id = withdrawInput.safeParse(applicationId);
    const userId = await getCandidateSessionUserId();
    if (!id.success || !userId) return 'failed';
    try {
      return await withdrawMine(userId, id.data);
    } catch (error) {
      log.error(
        { area: 'candidate-withdraw', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'failed',
      );
      return 'failed';
    }
  },
);
