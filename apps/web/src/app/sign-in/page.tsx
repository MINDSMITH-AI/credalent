import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { mintMark } from '@/features/sign-in/components/AuthPage.tsx';
import { proofLabels } from '../proofLabels.tsx';
import { SignInForm } from '@/features/sign-in/components/SignInForm.tsx';
import { isSettingsStepUp, safeNext, safeSettingsNext, signInError } from '@/features/sign-in/domain/signIn.ts';
import { continueWithEmail } from '@/features/sign-in/services/continueWithEmail.ts';
import { googleConfigured } from '@/server/auth';
import { candidateSignedIn } from '@/features/candidate-sign-in/services/candidateSignedIn.ts';
import { pilotMode } from '@/server/flags';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('signIn.title') };
}

// Public: the recruiter sign-in page (AIV-P0-009). It renders even with no tenant configured, so the deploy keeps
// working; the action then answers "Sign-in is not set up in this environment yet."
export default async function SignInPage({ searchParams }: PageProps<'/sign-in'>) {
  const { next, error } = await searchParams;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const errorKey = signInError(error);
  // AIV-P1-480: Settings asking for a second factor says so and returns to the section asked for.
  const forSettings = isSettingsStepUp(error, next);
  // AIV-P1-348 D-19: a candidate who opens the recruiter door (/app redirects here) is told so. Only whether a candidate
  // session exists is read, never who; the candidate site is closed while the pilot runs.
  const candidate = !pilotMode() && (await candidateSignedIn());
  return (
    <SignInForm
      action={continueWithEmail}
      next={forSettings ? safeSettingsNext(next) : safeNext(next)}
      error={errorKey && t(forSettings ? 'signIn.errors.settingsMfaRequired' : `signIn.errors.${errorKey}`)}
      google={googleConfigured()}
      stepUp={forSettings}
      candidateNotice={candidate ? { text: t('signIn.candidateNotice'), link: t('signIn.goToMyApplications') } : null}
      labels={{
        wordmark: t('shell.wordmark'),
        panelLabel: t('signIn.panelLabel'),
        headline: t.rich('signIn.headline', { mark: mintMark }),
        points: [t('signIn.points.cites'), t('signIn.points.claims'), t('signIn.points.people')],
        panelLead: t('signIn.panelLead'),
        proof: proofLabels(t),
        title: t('signIn.heading'),
        lead: t('signIn.lead'),
        email: t('signIn.email'),
        passwordNote: t('signIn.passwordNote'),
        errorLead: t(forSettings ? 'signIn.settingsErrorLead' : 'signIn.errorLead'),
        remember: t('signIn.remember'),
        signIn: t('signIn.continue'),
        google: t('signIn.google'),
        newHere: t('signIn.newHere'),
        createWorkspace: t('signIn.createWorkspace'),
        home: t('signIn.home'),
      }}
    />
  );
}
