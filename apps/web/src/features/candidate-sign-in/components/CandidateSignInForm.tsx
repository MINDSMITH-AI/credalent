// The candidate door on the same AuthPage as the recruiter's SignIn (AIV-P1-348). Deviations: its own headline and
// points (a candidate is not hiring); no "Keep me signed in" (the candidate session has one length); no proof cards
// (they show a recruiter's ranking). "Continue with Google" sends no domain_hint, for the reason in authorizationParams'
// shortcut (signIn.ts), so Google is one click on the tenant's page. No email field: the email is typed on the tenant's
// page, so it never travels in a URL (AGENTS.md 1.2).
import { Button } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AuthPage } from '@/features/sign-in';
import { signUpHref } from '@/features/candidate-account/domain/signup.ts';

type Props = {
  /** The server action that starts the candidate sign-in at the tenant. */
  action: (form: FormData) => Promise<void>;
  /** Already sanitised; posted back and sanitised again by the action. */
  next: string;
  /** A message to show, already translated, or null. */
  error: string | null;
  labels: {
    wordmark: string;
    panelLabel: string;
    headline: ReactNode;
    panelLead: string;
    points: readonly string[];
    title: string;
    lead: string;
    jobs: string;
    signIn: string;
    passwordNote: string;
    or: string;
    google: string;
    noAccount: string;
    createAccount: string;
  };
};

export function CandidateSignInForm({ action, next, error, labels: l }: Props) {
  return (
    <AuthPage
      wordmark={l.wordmark}
      panelLabel={l.panelLabel}
      headline={l.headline}
      panelLead={l.panelLead}
      points={l.points}
      title={l.title}
      lead={l.lead}
      homeHref="/candidates"
      headerLink={{ label: l.jobs, href: '/jobs' }}
    >
      {error && (
        <p role="alert" className="text-body text-text">
          {error}
        </p>
      )}
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next} />
        <Button type="submit" variant="primary" size="large">
          {l.signIn}
        </Button>
        <p className="text-center text-meta text-text-2">{l.or}</p>
        <Button type="submit" size="large">
          {l.google}
        </Button>
        <p className="rounded-[10px] bg-surface-subtle p-3.5 text-meta text-text-2">{l.passwordNote}</p>
      </form>
      <p className="text-body text-text-2">
        {l.noAccount}{' '}
        <Link href={signUpHref(next)} className="font-semibold text-text underline decoration-1 underline-offset-3">
          {l.createAccount}
        </Link>
      </p>
    </AuthPage>
  );
}
