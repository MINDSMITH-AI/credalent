import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, CheckIcon, Input, Label, Select, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { PLUS_CHECKOUT } from '@/features/candidate-plus/domain/checkout.ts';
import { CANDIDATE_HOME, signInHref } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { signUpHref, type SignUpState, type SignUpStep } from '../domain/signup.ts';

export type CandidateSignUpProps = {
  /** Signed out: the buttons that start the candidate user flow. Profile: the full name and work type form. */
  step: Exclude<SignUpStep, 'done'>;
  /** The server action that starts the candidate sign-in at the tenant (AIV-P0-011). */
  startAction: (form: FormData) => Promise<void>;
  /** Where sign-up ends (already sanitised): the tenant returns to sign-up with it, and the profile form posts it. */
  next: string;
  /** The job they are on their way to apply to, by title; null when they came from elsewhere. */
  job: string | null;
  /** The job types the published catalogue offers, with their stored label. */
  workTypes: readonly { value: string; label: string }[];
  /** The price on "Create account and start Plus" (AIV-P4-004); null, hiding it, where Plus cannot be bought. */
  plusPrice: string | null;
  /** The profile form's posted action, its last result and whether it is running. */
  action: (form: FormData) => void;
  state: SignUpState;
  pending: boolean;
};

const PERKS = ['jobs', 'applications', 'requests'] as const;

// Deviation from the CSignUp artboard: no "A CV check against one job at a time." perk until the CV check is built (AIV-P1-492, AIV-P3-011).
// Deviation from the CSignUp artboard: a visitor who chose Plus on Plans gets the Plus button first, as the primary one.
// Deviation from the CSignUp artboard: someone sent here by Apply sees the job in the title (AIV-P1-788).
// The CSignUp artboard: the form on the start side, "What you get, free" beside it (stacked when narrow). Email,
// password and verification are on the tenant's page, so the app shows no email or password field.
export function CandidateSignUp(props: CandidateSignUpProps) {
  const t = useTranslations('candidate.signup');
  return (
    <div className="mx-auto flex max-w-245 flex-wrap items-start gap-x-14 gap-y-8">
      <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5">
        <PageHeader
          title={props.job ? t('titleToApply', { title: props.job }) : t('title')}
          description={`${t('lead')} ${t('free')}`}
        />
        {props.step === 'signedOut' ? <Start {...props} /> : <Profile {...props} />}
      </div>
      <Card title={t('perks.title')} level={2} className="min-w-0 flex-[1_1_320px]">
        <ul className="flex flex-col gap-3">
          {PERKS.map((key) => (
            <li key={key} className="flex items-start gap-3">
              <CheckIcon className="mt-1 size-4 flex-none text-brand-text" />
              <span>{t(`perks.${key}`)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 border-t border-border pt-3 text-meta text-text-2">{t('sharing')}</p>
        <p className="mt-3 text-meta text-text-2">{t('payRule')}</p>
      </Card>
    </div>
  );
}

/**
 * "Create free account" and, where Plus can be bought, "Create account and start Plus": each posts as `next` where it
 * leads, so the free one never ends on the payment page.
 */
function CreateButtons({
  next,
  plusPrice,
  disabled,
  to = (path) => path,
}: Pick<CandidateSignUpProps, 'next' | 'plusPrice'> & { disabled?: boolean; to?: (path: string) => string }) {
  const t = useTranslations('candidate.signup');
  const wantsPlus = plusPrice !== null && next === PLUS_CHECKOUT;
  const free = (
    <Button
      key="free"
      type="submit"
      name="next"
      value={to(wantsPlus ? CANDIDATE_HOME : next)}
      size="large"
      variant={wantsPlus ? 'secondary' : 'primary'}
      disabled={disabled}
    >
      {t('create')}
    </Button>
  );
  const plus = plusPrice !== null && (
    <Button
      key="plus"
      type="submit"
      name="next"
      value={to(PLUS_CHECKOUT)}
      size="large"
      variant={wantsPlus ? 'primary' : 'secondary'}
      disabled={disabled}
    >
      {t('createWithPlus', { price: plusPrice })}
    </Button>
  );
  return wantsPlus ? [plus, free] : [free, plus];
}

function Start({ startAction, next, plusPrice }: CandidateSignUpProps) {
  const t = useTranslations('candidate.signup');
  return (
    <>
      {/* Both open the candidate user flow, where email with password or Google is chosen; no email in the URL. */}
      <form action={startAction} className="flex flex-col gap-3">
        <CreateButtons next={next} plusPrice={plusPrice} to={signUpHref} />
        <Button type="submit" name="next" value={signUpHref(next)} size="large">
          {t('google')}
        </Button>
      </form>
      <p className="text-text-2">
        {t('haveAccount')}{' '}
        <Link href={signInHref(next)} className="font-bold text-text underline underline-offset-3">
          {t('signIn')}
        </Link>
      </p>
    </>
  );
}

function Profile({ next, workTypes, plusPrice, action, state, pending }: CandidateSignUpProps) {
  const t = useTranslations();
  const error = (field: keyof SignUpState['errors']) => {
    const key = state.errors[field];
    return key ? (
      <p id={`signup-${field}-error`} className="text-meta font-bold text-text">
        {t(`candidate.signup.errors.${key}`)}
      </p>
    ) : null;
  };
  const described = (field: keyof SignUpState['errors'], hint?: string) =>
    [state.errors[field] && `signup-${field}-error`, hint].filter(Boolean).join(' ') || undefined;
  return (
    <>
      {state.failed && (
        <p role="alert" className="text-body text-text">
          {t('candidate.signup.errors.failed')}
        </p>
      )}
      {/* Validated on the server (the same zod schema), so each message comes from i18n, next to its field. Keyed on
          the result, so a refused submit shows the fields again with what was typed. */}
      <form key={JSON.stringify(state)} action={action} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="signup-fullName">{t('candidate.signup.fullName')}</Label>
          <Input
            id="signup-fullName"
            name="fullName"
            autoComplete="name"
            maxLength={200}
            aria-required
            aria-invalid={Boolean(state.errors.fullName) || undefined}
            aria-describedby={described('fullName')}
            defaultValue={state.values.fullName}
          />
          {error('fullName')}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="signup-workType">{t('candidate.signup.workType')}</Label>
          <Select
            id="signup-workType"
            name="workType"
            aria-required
            aria-invalid={Boolean(state.errors.workType) || undefined}
            aria-describedby={described('workType', 'signup-workType-hint')}
            defaultValue={state.values.workType}
          >
            <option value="" disabled>
              {t('candidate.signup.choose')}
            </option>
            {workTypes.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <p id="signup-workType-hint" className="text-meta text-text-2">
            {t('candidate.signup.workTypeHint')}
          </p>
          {error('workType')}
        </div>
        <CreateButtons next={next} plusPrice={plusPrice} disabled={pending} />
      </form>
    </>
  );
}
