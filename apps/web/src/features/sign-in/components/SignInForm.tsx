// Sign in (AIV-P1-516), the form of R-SignIn on the shared AuthPage, whose header lists the page's deviations. The
// email field comes first (AIV-P1-531): the action sends an address with an account to the tenant and one without to
// /signup. The primary button reads "Continue with email" and goes to the tenant's page, where the email and password are typed;
// "Keep me signed in" stays, since it sets the session length (auth.ts); no environment pill, language switch or footer
// links (Arabic and the legal pages are not shipped). Deviation: when Settings asks for a second factor (`stepUp`) Google is
// the first, primary button and email the secondary one, because Google proves a second factor and a password may not.
import { Button, Checkbox, Field, Input, Link as TextLink, Note } from '@credalent/ui';
import type { ReactNode } from 'react';
import { CANDIDATE_HOME } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { signUpPath } from '../domain/signIn.ts';
import { AuthPage, type ProofLabels } from './AuthPage.tsx';

type SignInFormLabels = {
  wordmark: string;
  panelLabel: string;
  headline: ReactNode;
  panelLead: string;
  proof: ProofLabels;
  points: readonly string[];
  title: string;
  email: string;
  lead: string;
  passwordNote: string;
  remember: string;
  signIn: string;
  errorLead: string;
  google: string;
  newHere: string;
  createWorkspace: string;
  home: string;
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
  /**
   * Shown when the browser holds a candidate session (AIV-P1-348 D-19): who they are signed in as and the way to My
   * applications; the recruiter sign-in below stays offered. Null otherwise.
   */
  candidateNotice: { text: string; link: string } | null;
  /** Settings asked for a second factor: Google proves one, a password alone may not, so Google is the primary button. */
  stepUp?: boolean;
};

export function SignInForm({ action, next, error, labels: l, google, candidateNotice, stepUp }: SignInFormProps) {
  const googleFirst = Boolean(stepUp && google);
  const emailButton = (
    <Button type="submit" name="method" value="password" variant={googleFirst ? 'secondary' : 'primary'} size="large">
      {l.signIn}
    </Button>
  );
  const googleButton = google && (
    <Button
      type="submit"
      name="method"
      value="google"
      formNoValidate
      variant={googleFirst ? 'primary' : 'secondary'}
      size="large"
    >
      {l.google}
    </Button>
  );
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
      headerLink={{ label: l.home, href: '/' }}
    >
      {error && (
        <Note tone="err" lead={l.errorLead}>
          <span role="alert">{error}</span>
        </Note>
      )}
      {candidateNotice && (
        <Note>
          {candidateNotice.text} <TextLink href={CANDIDATE_HOME}>{candidateNotice.link}</TextLink>
        </Note>
      )}
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next} />
        <Field label={l.email}>
          {(control) => <Input {...control} name="email" type="email" autoComplete="email" required />}
        </Field>
        <Checkbox name="remember" label={l.remember} className="min-h-11" />
        {googleFirst ? googleButton : emailButton}
        {googleFirst ? emailButton : googleButton}
        <Note>{l.passwordNote}</Note>
      </form>
      <p className="text-meta text-text-3">
        {l.newHere} <TextLink href={signUpPath(next)}>{l.createWorkspace}</TextLink>
      </p>
    </AuthPage>
  );
}
