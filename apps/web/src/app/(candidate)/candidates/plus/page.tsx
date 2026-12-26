import { isSignedUp } from '@credalent/candidate-accounts';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { signUpHref } from '@/features/candidate-account/domain/signup.ts';
import { PLUS_CHECKOUT } from '@/features/candidate-plus/domain/checkout.ts';
import { myPlan, PLUS_SUBSCRIPTION } from '@/features/candidate-plus/domain/plan.ts';
import { signInHref } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getCandidateAccounts } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { getPlusPlan, plusPrice } from '@/server/candidateBilling';
import { candidateSite } from '@/server/flags';
import { SubscriptionView } from './SubscriptionView.tsx';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // One person's page, never indexed (AIV-P5-005).
  return { title: t('candidate.plus.manage.title'), robots: { index: false, follow: false } };
}

// The signed-in candidate's own Plus (AIV-P4-006); someone who never had it is shown what it is.
export default async function PlusSubscriptionPage() {
  candidateSite();
  const userId = await getCandidateSessionUserId();
  if (!userId) redirect(signInHref(PLUS_SUBSCRIPTION));
  const accounts = getCandidateAccounts();
  if (!isSignedUp(await accounts.withAccount(userId, (ctx) => accounts.getMyAccount(ctx))))
    redirect(signUpHref(PLUS_SUBSCRIPTION));
  const plan = myPlan(await getPlusPlan(userId));
  if (!plan || plan.state === 'pending') redirect(PLUS_CHECKOUT);
  return <SubscriptionView plan={plan} price={plusPrice()} />;
}
