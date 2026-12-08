import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata, Route } from 'next';
import { redirect } from 'next/navigation';
import { inkMark } from '@/features/sign-in/components/AuthPage.tsx';
import { SignUpForm } from '@/features/sign-in/components/SignUpForm.tsx';
import { safeNext, signInHref, signUpStartPath } from '@/features/sign-in/domain/signIn.ts';
import { getSessionUserId } from '@/server/auth';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: `${t('signUp.title')} · ${t('app.title')}` };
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
      labels={{
        wordmark: t('shell.wordmark'),
        headline: t.rich('signIn.headline', { mark: inkMark }),
        panelLead: t('signUp.panelLead'),
        proof: {
          name: t('signIn.proof.name'),
          role: t('signIn.proof.role'),
          score: t('signIn.proof.score'),
          evidence: t.rich('signIn.proof.evidence', { mark: inkMark }),
          source: t('signIn.proof.source'),
        },
        points: [t('signup.points.define'), t('signup.points.rank'), t('signup.points.decide')],
        title: t('signUp.title'),
        lead: t('signUp.lead'),
        start: t('signUp.start'),
        next: t('signIn.passwordNote'),
        haveAccount: t('signUp.haveAccount'),
        signIn: t('signUp.signIn'),
      }}
    />
  );
}
