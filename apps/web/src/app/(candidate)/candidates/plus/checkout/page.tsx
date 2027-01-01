import { isSignedUp } from '@credalent/candidate-accounts';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata, Route } from 'next';
import { redirect } from 'next/navigation';
import {
  ALREADY_PLUS,
  checkoutStep,
  PLUS_CHECKOUT,
  PLUS_ON_SALE,
  PLUS_PAID,
} from '@/features/candidate-plus/domain/checkout.ts';
import { signUpHref } from '@/features/candidate-account/domain/signup.ts';
import { signInHref } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getCandidateAccounts } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { getPlusPlan, plusPrice } from '@/server/candidateBilling';
import { candidateSite } from '@/server/flags';
import { getPlusPayments } from '@/server/plusPayments';
import { CheckoutView } from './CheckoutView.tsx';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // One person's page, never indexed (AIV-P5-005).
  return { title: t('candidate.plus.checkout.title'), robots: { index: false, follow: false } };
}

// Paying for Plus (AIV-P4-004): the signed-in candidate's own plan only.
export default async function PlusCheckoutPage({ searchParams }: PageProps<'/candidates/plus/checkout'>) {
  candidateSite();
  const back = (await searchParams)['paid'] !== undefined;
  const here = back ? PLUS_PAID : PLUS_CHECKOUT;
  const userId = await getCandidateSessionUserId();
  if (!userId) redirect(signInHref(here));
  const accounts = getCandidateAccounts();
  if (!isSignedUp(await accounts.withAccount(userId, (ctx) => accounts.getMyAccount(ctx)))) redirect(signUpHref(here));
  const step = checkoutStep(await getPlusPlan(userId), { back, available: getPlusPayments() !== null });
  if (step === 'already_plus') redirect(ALREADY_PLUS as Route);
  // No price, tool list or pay button while nothing new is sold; Plans says Plus is still being built (AIV-P1-802).
  if (!PLUS_ON_SALE && (step === 'order' || step === 'unavailable')) redirect('/candidates/plans');
  return <CheckoutView step={step} price={plusPrice()} />;
}
