// Deviations from the SignIn artboard (docs/01-design/artboards/SignIn.dc.html): the primary button reads "Continue
// with email", not the white "Sign in with Microsoft" button, until the tenant federates Microsoft accounts (AIV-P1-058);
// no "Last used" tag, invite banner, trust row, glows, rise or float motion, or the other card states (Microsoft
// explainer, no account, choose a workspace); no "Email me a sign-in code" or company single sign-on (AIV-P1-057); the
// email field and "Forgot password?" are gone because the tenant's page owns both; no environment pill, language
// switch or footer links (Arabic and the legal pages are not shipped); "Keep me signed in" stays, since it sets the
// session length (auth.ts); the proof card is a plain decorative sample without the hatched claim range or competency
// rows; title 32/40 and card 472 px are the shared AuthPage sizes; the points explain a claim in plain words
// (AIV-P1-165 §15).
import { Button, Checkbox } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { signUpPath } from '../domain/signIn.ts';
import { AuthPage, type ProofLabels } from './AuthPage.tsx';

type SignInFormLabels = {
  wordmark: string;
  headline: ReactNode;
  panelLead: string;
  proof: ProofLabels;
  points: readonly string[];
  title: string;
  lead: string;
  passwordNote: string;
  remember: string;
  signIn: string;
  or: string;
  google: string;
  newHere: string;
  createWorkspace: string;
};

type SignInFormProps = {
  /** The server action that starts the sign-in at the tenant. */
  action: (form: FormData) => Promise<void>;
  /** Already sanitised; posted back and sanitised again by the action. */
  next: string;
  /** A message to show, already translated, or null. */
  error: string | null;
  labels: SignInFormLabels;
  /** Whether "Continue with Google" is offered: only when the environment has the Google settings (AIV-P0-928). */
  google: boolean;
};

export function SignInForm({ action, next, error, labels: l, google }: SignInFormProps) {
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
      {error && (
        <p role="alert" className="text-body text-text">
          {error}
        </p>
      )}
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next} />
        <Checkbox name="remember" label={l.remember} className="min-h-11" />
        <Button type="submit" name="method" value="password" variant="primary" size="large">
          {l.signIn}
        </Button>
        {google && (
          <>
            <p className="text-center text-meta text-text-2">{l.or}</p>
            <Button type="submit" name="method" value="google" size="large">
              {l.google}
            </Button>
          </>
        )}
        <p className="rounded-[10px] bg-surface-subtle p-3.5 text-meta text-text-2">{l.passwordNote}</p>
      </form>
      <p className="text-body text-text-2">
        {l.newHere}{' '}
        <Link
          href={signUpPath(next) as Route}
          className="font-semibold text-text underline decoration-1 underline-offset-3"
        >
          {l.createWorkspace}
        </Link>
      </p>
    </AuthPage>
  );
}
