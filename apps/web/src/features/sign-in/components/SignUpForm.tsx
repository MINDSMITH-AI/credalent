// Create your workspace (AIV-P1-516), the form of R-SignUp on the shared AuthPage, whose header lists the page's shared
// deviations. Also: no "Workspace name", "Work email" or "We are" fields, no "An agency" or "An in-house team" choice and
// no "Continue with Microsoft" here: the tenant's page holds the email, the workspace is named and made after
// sign-up (every workspace starts in-house; an admin sets an agency, AIV-P0-906), and "Continue with Google" posts to the sign-in action (AIV-P0-928, AIV-P1-493). The button reads "Continue with email", not "Create workspace": it opens the tenant's page, where the account is created, and the
// workspace is created after it. The button is a link to the flow-start route, which refuses prefetches so a visit never overwrites a
// sign-in's PKCE cookies (AIV-P0-009).
import { Button, buttonClassName, Link as TextLink, Note } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AuthPage, type ProofLabels } from './AuthPage.tsx';

type Props = {
  /** `/signup/start`, with the sanitised `next`. */
  startHref: string;
  signInHref: string;
  /** "Continue with Google" posts to the sign-in action, as on /sign-in (AIV-P1-493): only where Google is configured. */
  google?: { action: (form: FormData) => Promise<void>; next: string } | undefined;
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
    google: string;
  };
};

export function SignUpForm({ startHref, signInHref, google, labels: l }: Props) {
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
      {google && (
        <form action={google.action}>
          <input type="hidden" name="next" value={google.next} />
          <Button type="submit" name="method" value="google" size="large" className="w-full">
            {l.google}
          </Button>
        </form>
      )}
      <Note>{l.next}</Note>
      <p className="text-meta text-text-3">
        {l.haveAccount} <TextLink href={signInHref}>{l.signIn}</TextLink>
      </p>
    </AuthPage>
  );
}
