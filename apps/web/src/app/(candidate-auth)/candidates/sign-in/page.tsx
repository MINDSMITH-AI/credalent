import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { mintMark } from '@/features/sign-in';
import { CandidateSignInForm } from '@/features/candidate-sign-in/components/CandidateSignInForm.tsx';
import { candidateSafeNext } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { startCandidateSignIn } from '@/features/candidate-sign-in/services/startCandidateSignIn.ts';
import { signInError } from '@/features/sign-in/domain/signIn.ts';
import { applyingTo } from '@/server/apply';
import { failedSignInNext } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('candidate.signIn.title') };
}

// Public: the candidate sign-in page (AIV-P0-011). It renders with no candidate settings too; the action then answers
// "Sign-in is not set up in this environment yet."
export default async function CandidateSignInPage({ searchParams }: PageProps<'/candidates/sign-in'>) {
  candidateSite();
  const { next, error } = await searchParams;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const to = next === undefined && error ? await failedSignInNext() : candidateSafeNext(next);
  const job = await applyingTo(to);
  const errorKey = signInError(error);
  return (
    <CandidateSignInForm
      action={startCandidateSignIn}
      next={to}
      error={errorKey && t(`signIn.errors.${errorKey}`)}
      labels={{
        wordmark: t('shell.wordmark'),
        panelLabel: t('signIn.panelLabel'),
        headline: t.rich('candidate.signIn.headline', { mark: mintMark }),
        panelLead: t('candidate.signIn.panelLead'),
        points: [
          t('candidate.signIn.points.status'),
          t('candidate.signIn.points.evidence'),
          t('candidate.signIn.points.people'),
        ],
        title: t('candidate.signIn.heading'),
        jobs: t('candidate.signIn.jobs'),
        lead: job ? t('candidate.signIn.applying', { title: job }) : t('candidate.signIn.lead'),
        signIn: t('signIn.continue'),
        passwordNote: t('signIn.passwordNote'),
        or: t('signIn.or'),
        google: t('signIn.google'),
        noAccount: t('candidate.signIn.noAccount'),
        createAccount: t('candidate.signIn.createAccount'),
      }}
    />
  );
}
