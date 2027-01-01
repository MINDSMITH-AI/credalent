'use server';

import type { CheckoutStart } from '@credalent/billing';
import { isSignedUp } from '@credalent/candidate-accounts';
import { log } from '@credalent/observability';
import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { signUpHref } from '@/features/candidate-account/domain/signup.ts';
import { signInHref } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getCandidateAccounts } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { getPlusPlan } from '@/server/candidateBilling';
import { candidateSite } from '@/server/flags';
import { getPlusPayments } from '@/server/plusPayments';
import { sessionEntry } from '@/server/publicEntry';
import { PLUS_CHECKOUT, PLUS_ON_SALE } from '../domain/checkout.ts';

/**
 * Opens Stripe's page for the signed-in candidate to pay for Plus, or for a renewal that failed. Nothing is granted
 * here, an account that has Plus or has just paid gets no page to pay on, and nothing new is sold (PLUS_ON_SALE).
 */
export const startPlusCheckout = sessionEntry(
  "opens Stripe's payment page for the signed-in candidate's own account",
  async (): Promise<CheckoutStart | 'failed'> => {
    candidateSite();
    const userId = await getCandidateSessionUserId();
    if (!userId) redirect(signInHref(PLUS_CHECKOUT) as Route);
    // SAFETY: the page's own check, made again: a session outlives an account deleted on another device.
    const accounts = getCandidateAccounts();
    if (!isSignedUp(await accounts.withAccount(userId, (ctx) => accounts.getMyAccount(ctx))))
      redirect(signUpHref(PLUS_CHECKOUT) as Route);
    // SAFETY: mutation check: removed this refusal -> "sells nothing new while no Plus tool is built" failed
    // shortcut: a renewal that ends between this read and Stripe's answer could still open a new page; move the rule
    // into startCheckout's own lock if that ever shows.
    if (!PLUS_ON_SALE && (await getPlusPlan(userId)).status !== 'past_due') redirect('/candidates/plans');
    try {
      return (await getPlusPayments()?.startCheckout(userId)) ?? 'failed';
    } catch (error) {
      // The name only: Stripe's message can repeat what it was sent.
      log.error({ area: 'plus-checkout', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'failed');
      return 'failed';
    }
  },
);
