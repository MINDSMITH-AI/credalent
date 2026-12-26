'use server';

import type { CheckoutStart } from '@credalent/billing';
import { log } from '@credalent/observability';
import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { signInHref } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { getPlusPayments } from '@/server/plusPayments';
import { sessionEntry } from '@/server/publicEntry';
import { PLUS_CHECKOUT } from '../domain/checkout.ts';

/**
 * Opens Stripe's page for the signed-in candidate to pay for Plus, or for a renewal that failed. Nothing is granted
 * here, and an account that has Plus or has just paid gets no page to pay on.
 */
export const startPlusCheckout = sessionEntry(
  "opens Stripe's payment page for the signed-in candidate's own account",
  async (): Promise<CheckoutStart | 'failed'> => {
    candidateSite();
    const userId = await getCandidateSessionUserId();
    if (!userId) redirect(signInHref(PLUS_CHECKOUT) as Route);
    try {
      return (await getPlusPayments()?.startCheckout(userId)) ?? 'failed';
    } catch (error) {
      // The name only: Stripe's message can repeat what it was sent.
      log.error({ area: 'plus-checkout', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'failed');
      return 'failed';
    }
  },
);
