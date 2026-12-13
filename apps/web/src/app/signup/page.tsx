import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata, Route } from 'next';
import { redirect } from 'next/navigation';
import { mintMark } from '@/features/sign-in/components/AuthPage.tsx';
import { proofLabels } from '../proofLabels.tsx';
import { SignUpForm } from '@/features/sign-in/components/SignUpForm.tsx';
import { safeNext, signInHref, signUpStartPath } from '@/features/sign-in/domain/signIn.ts';
import { startSignIn } from '@/features/sign-in/services/startSignIn.ts';
import { getSessionUserId, googleConfigured } from '@/server/auth';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('signUp.title') };
}

// Public: the branded recruiter sign-up page (AIV-P1-349). It starts nothing itself: its button opens /signup/start,
// which owns the OIDC flow, the prefetch guard and the signed-in redirect.
export default async function SignUpPage({ searchParams }: PageProps<'/signup'>) {
  const { next } = await searchParams;
  const to = safeNext(next);
  // A signed-in person has nothing to sign up for: straight to where they were going (as /signup/start does).
  if ((await getSessionUserId()) !== null) redirect(to as Route);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <SignUpForm
      startHref={signUpStartPath(to)}
      signInHref={signInHref(to)}
      google={googleConfigured() ? { action: startSignIn, next: to } : undefined}
      labels={{
        wordmark: t('shell.wordmark'),
        panelLabel: t('signIn.panelLabel'),
        headline: t.rich('signIn.headline', { mark: mintMark }),
        panelLead: t('signUp.panelLead'),
        proof: proofLabels(t),
        points: [t('signup.points.define'), t('signup.points.rank'), t('signup.points.decide')],
        title: t('signUp.title'),
        lead: t('signUp.lead'),
        start: t('signUp.start'),
        next: t('signIn.passwordNote'),
        haveAccount: t('signUp.haveAccount'),
        signIn: t('signUp.signIn'),
        google: t('signIn.google'),
      }}
    />
  );
}
