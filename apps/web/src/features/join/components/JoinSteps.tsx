// The steps JoinPage frames (AIV-P2-217, R-Join); the page's deviations are listed in JoinPage.tsx.
import { ArrowRightIcon, Avatar, Button, buttonClassName, Card, Field, Input } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';

type SignInStepProps = {
  /** The sign-in page, returning to this invitation. */
  emailHref: string;
  /** Offered only where Google sign-in is configured: the action that starts it, returning to `next`. */
  google: { action: (form: FormData) => Promise<void>; next: string } | null;
  labels: { email: string; google: string; notExpecting: string };
};

/** Step one for a visitor with no session: the ways to sign in that work, one primary. */
export function SignInStep({ emailHref, google, labels }: SignInStepProps) {
  return (
    <>
      <div className="flex flex-col gap-2.5">
        {google && (
          <form action={google.action} className="flex flex-col">
            <input type="hidden" name="next" value={google.next} />
            <Button type="submit" name="method" value="google" size="large">
              {labels.google}
            </Button>
          </form>
        )}
        <Link href={emailHref as Route} className={buttonClassName('primary', 'large')}>
          {labels.email}
          <ArrowRightIcon />
        </Link>
      </div>
      <p className="text-meta text-text-3">{labels.notExpecting}</p>
    </>
  );
}

type InviterWordsProps = {
  /** The inviter's words, already in quotation marks. */
  words: string;
  /** The inviter's name, or blank when their account has none: the avatar then shows the neutral person. */
  name: string;
  /** Under the words: the inviter's name, or the workspace's when they have none. */
  from: string;
};

/** "A few words" from the inviter (AIV-P2-209), on steps one and two: their own plain text, in which nothing becomes a link. */
export function InviterWords({ words, name, from }: InviterWordsProps) {
  return (
    <Card tone="inset" contentClassName="flex items-start gap-3">
      <Avatar name={name} />
      <figure className="min-w-0">
        <blockquote className="text-body wrap-anywhere whitespace-pre-line text-text">{words}</blockquote>
        <figcaption className="text-meta text-text-3">{from}</figcaption>
      </figure>
    </Card>
  );
}

type JoinFormProps = {
  action: (form: FormData) => void;
  token: string;
  pending: boolean;
  /** The refusal to show, already translated, or null. */
  error: string | null;
  /** "Your name", asked only of an account that has none; it starts as the name the inviter typed, if any. */
  name: { label: string; value: string; onChange: (value: string) => void; maxLength: number } | null;
  /** "Join <workspace>". */
  label: string;
};

/** Signed in as the invited address: posts the link's token and, when asked, a name; the server takes the rest from the session. */
export function JoinForm({ action, token, pending, error, name, label }: JoinFormProps) {
  return (
    <form action={action} className="flex flex-col gap-4.5">
      <input type="hidden" name="token" value={token} />
      {name && (
        <Field label={name.label}>
          {(control) => (
            <Input
              {...control}
              name="name"
              autoComplete="name"
              required
              maxLength={name.maxLength}
              // Controlled: React resets an uncontrolled field when the action answers, and a refusal must keep what was typed.
              value={name.value}
              onChange={(event) => name.onChange(event.target.value)}
            />
          )}
        </Field>
      )}
      {error && (
        <p role="alert" className="text-body text-err-text">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" size="large" disabled={pending}>
        {label}
        <ArrowRightIcon />
      </Button>
    </form>
  );
}

type FirstStepsProps = { steps: readonly { href: string; title: string; hint: string }[] };

/** Step three: where to start, each a link the member may open. */
export function FirstSteps({ steps }: FirstStepsProps) {
  return (
    <ol className="flex flex-col gap-2.5">
      {steps.map(({ href, title, hint }, i) => (
        <Card as="li" flush key={href}>
          <Link
            href={href as Route}
            className="flex min-h-11 items-center gap-3.5 px-4.5 py-4 text-text no-underline transition-colors duration-motion ease-case hover:bg-surface-subtle motion-reduce:transition-none"
          >
            <span
              aria-hidden="true"
              className="grid size-8 flex-none place-items-center rounded-full bg-score-fill text-chip text-on-brand"
            >
              {i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <b className="block text-card">{title}</b>
              <span className="text-meta text-text-3">{hint}</span>
            </span>
            <ArrowRightIcon className="size-4.5 flex-none" />
          </Link>
        </Card>
      ))}
    </ol>
  );
}
