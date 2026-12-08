// The SignUp artboard (docs/01-design/artboards/SignUp.dc.html) on the shared AuthPage. Deviations: no form fields, no
// "Create workspace and add a job" or single sign-on button (the workspace is made after sign-up; AIV-P1-057 adds single
// sign-on); no Google option (Google goes direct from /sign-in, AIV-P0-928); the proof cards are the SignIn design's, so
// both doors look alike. The button is a link to the flow-start route, which refuses prefetches so a visit never
// overwrites a sign-in's PKCE cookies (AIV-P0-009).
import { buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AuthPage, type ProofLabels } from './AuthPage.tsx';

type Props = {
  /** `/signup/start`, with the sanitised `next`. */
  startHref: string;
  signInHref: string;
  labels: {
    wordmark: string;
    headline: ReactNode;
    panelLead: string;
    proof: ProofLabels;
    points: readonly string[];
    title: string;
    lead: string;
    start: string;
    next: string;
    haveAccount: string;
    signIn: string;
  };
};

export function SignUpForm({ startHref, signInHref, labels: l }: Props) {
  return (
    <AuthPage
      wordmark={l.wordmark}
      headline={l.headline}
      panelLead={l.panelLead}
      proof={l.proof}
      points={l.points}
      title={l.title}
      lead={l.lead}
    >
      <Link href={startHref as Route} prefetch={false} className={`${buttonClassName('primary', 'large')} w-full`}>
        {l.start}
      </Link>
      <p className="rounded-[10px] bg-surface-subtle p-3.5 text-meta text-text-2">{l.next}</p>
      <p className="text-body text-text-2">
        {l.haveAccount}{' '}
        <Link href={signInHref as Route} className="font-semibold text-text underline decoration-1 underline-offset-3">
          {l.signIn}
        </Link>
      </p>
    </AuthPage>
  );
}
