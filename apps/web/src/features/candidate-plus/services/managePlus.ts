'use server';

import type { PlusPayments } from '@credalent/billing';
import { log } from '@credalent/observability';
import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { signInHref } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { getPlusPayments } from '@/server/plusPayments';
import { sessionEntry } from '@/server/publicEntry';
import { PLUS_SUBSCRIPTION, type ManageResult } from '../domain/plan.ts';

async function manage(
  userId: string | null,
  change: (payments: PlusPayments, userId: string) => Promise<boolean>,
): Promise<ManageResult> {
  if (!userId) redirect(signInHref(PLUS_SUBSCRIPTION) as Route);
  try {
    const payments = getPlusPayments();
    if (!payments) return 'failed';
    await change(payments, userId);
    return 'done';
  } catch (error) {
    // The name only: Stripe's message can repeat what it was sent.
    log.error({ area: 'plus-manage', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'failed');
    return 'failed';
  }
}

export const cancelPlus = sessionEntry(
  "stops the renewal of the signed-in candidate's own Plus, which runs to the end of the paid month",
  async (): Promise<ManageResult> => {
    candidateSite();
    return manage(await getCandidateSessionUserId(), (payments, userId) => payments.cancel(userId));
  },
);

export const resumePlus = sessionEntry(
  "renews the signed-in candidate's own cancelled Plus again, charging nothing now",
  async (): Promise<ManageResult> => {
    candidateSite();
    return manage(await getCandidateSessionUserId(), (payments, userId) => payments.resume(userId));
  },
);
