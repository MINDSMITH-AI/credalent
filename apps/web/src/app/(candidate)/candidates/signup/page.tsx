import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { jobTypeChoices } from '@credalent/jobs';
import type { Metadata, Route } from 'next';
import { redirect } from 'next/navigation';
import { signUpNext, signUpStep } from '@/features/candidate-account/domain/signup.ts';
import { startCandidateSignIn } from '@/features/candidate-sign-in/services/startCandidateSignIn.ts';
import { applyingTo } from '@/server/apply';
import { getCandidateAccounts, identityDisplayName } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { PLUS_ON_SALE } from '@/features/candidate-plus/domain/checkout.ts';
import { plusPrice } from '@/server/candidateBilling';
import { candidateSite } from '@/server/flags';
import { getCatalogue } from '@/server/jobs';
import { getPlusPayments } from '@/server/plusPayments';
import { SignUpView } from './SignUpView.tsx';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('candidate.signup.title') };
}

// Public when signed out (the sign-up panel); with a candidate session, the session user's own account only (AIV-P3-007).
export default async function CandidateSignUpPage({ searchParams }: PageProps<'/candidates/signup'>) {
  candidateSite();
  const next = signUpNext((await searchParams).next);
  const userId = await getCandidateSessionUserId();
  const accounts = getCandidateAccounts();
  const account = userId ? await accounts.withAccount(userId, (ctx) => accounts.getMyAccount(ctx)) : null;
  const step = signUpStep(userId, account);
  // A sanitised candidate path (signUpNext), which typed routes cannot see.
  if (step === 'done') redirect(next as Route);
  // Prefilled from the tenant's display name until the candidate chooses one.
  const fullName = account ? (account.fullName ?? (await identityDisplayName(account.id)) ?? '') : '';
  // The work types only for the profile form: the published catalogue's job types (ADR-013 point 15).
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const workTypes =
    step === 'profile'
      ? jobTypeChoices(await getCatalogue().getPublishedCatalogue()).map((j) => ({
          value: j.key,
          label: j.deprecated ? t('candidate.signup.deprecatedOption', { label: j.label }) : j.label,
        }))
      : [];
  return (
    <SignUpView
      step={step}
      startAction={startCandidateSignIn}
      next={next}
      job={await applyingTo(next)}
      workTypes={workTypes}
      plusPrice={PLUS_ON_SALE && getPlusPayments() ? plusPrice() : null}
      fullName={fullName}
    />
  );
}
