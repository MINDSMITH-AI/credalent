// Create your workspace (AIV-P1-516), the form of R-SignUp on the shared AuthPage, whose header lists the page's shared
// deviations. Also: no "Workspace name", "Work email" or "We are" fields, no "An agency" or "An in-house team" choice and
// no "Continue with Google or Microsoft" here: the tenant's page holds the email, the workspace is named and made after
// sign-up (every workspace starts in-house; an admin sets an agency, AIV-P0-906), and Google goes direct from /sign-in
// (AIV-P0-928). The button reads "Continue with email", not "Create workspace": it starts the tenant's sign-up, and the
// workspace is created after it. The button is a link to the flow-start route, which refuses prefetches so a visit never overwrites a
// sign-in's PKCE cookies (AIV-P0-009).
import { buttonClassName, Link as TextLink, Note } from '@credalent/ui';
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
    panelLabel: string;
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
      panelLabel={l.panelLabel}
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
      <Note>{l.next}</Note>
      <p className="text-meta text-text-3">
        {l.haveAccount} <TextLink href={signInHref}>{l.signIn}</TextLink>
      </p>
    </AuthPage>
  );
}
