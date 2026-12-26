import 'server-only';
import { PLUS_PRICE, type BillingContract, type PlusFeature, type PlusPlan } from '@credalent/billing';
import { createBilling } from '@credalent/billing/composition';
import { defaultLocale, defaultTimeZone, formatMoney, getTranslations } from '@credalent/i18n';
import { getCandidateSessionUserId } from './candidateAuth';
import { getDb } from './db';
import { getPlusPayments } from './plusPayments';
import { unauthorizedJson } from './unauthorizedJson';

// Whether the signed-in candidate has Plus (AIV-P4-001), for candidate pages, route handlers and server actions only. The
// account id is always the candidate session's, never client input. Recruiter code never reads it (AGENTS.md 1.8).

let billing: BillingContract | undefined;
const getBilling = (): BillingContract => (billing ??= createBilling(getDb()));

/** The plan of the signed-in candidate, for the Plans page (AIV-P4-003); `visitor` with no candidate session. */
export async function myPlan(
  entitlements: Pick<BillingContract, 'getEntitlements'> = getBilling(),
): Promise<'visitor' | 'free' | 'plus'> {
  const accountId = await getCandidateSessionUserId();
  if (!accountId) return 'visitor';
  return (await entitlements.getEntitlements(accountId, accountId))?.plan ?? 'free';
}

/**
 * Null when the candidate may use `feature`; otherwise the response to return: 401 with no candidate session, 403 with
 * "This is part of Plus" for Free. Check it before any work is queued.
 */
export async function requirePlus(
  feature: PlusFeature,
  entitlements: Pick<BillingContract, 'getEntitlements'> = getBilling(),
): Promise<Response | null> {
  const accountId = await getCandidateSessionUserId();
  if (!accountId) return unauthorizedJson();
  if ((await entitlements.getEntitlements(accountId, accountId))?.features.includes(feature)) return null;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return Response.json({ error: t('candidate.plus.required') }, { status: 403 });
}

/** The signed-in candidate's own subscription (AIV-P4-004); `userId` from the candidate session only. */
export const getPlusPlan = (userId: string): Promise<PlusPlan> => getBilling().plusPlan(userId);

/** What a month of Plus costs, as every page shows it. */
export const plusPrice = (): string => formatMoney(PLUS_PRICE, defaultLocale);

/**
 * Before the account is deleted (AIV-P4-006): stops everything that could charge it, or throws, and then nothing is
 * deleted. SAFETY: with Stripe's keys gone it cannot be stopped, so an account Stripe may still charge is not deleted.
 */
export async function closeMyPlus(userId: string): Promise<void> {
  const stripe = getPlusPayments();
  if (stripe) return stripe.close(userId);
  const { status, paid, pageOpen } = await getPlusPlan(userId);
  if (pageOpen || (paid && (status === 'active' || status === 'past_due')))
    throw new Error('Plus cannot be stopped: Stripe is not set up');
}
