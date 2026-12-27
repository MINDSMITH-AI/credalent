'use client';

import { QUOTE_MAX, REVIEW_RATINGS } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Checkbox, Field, Input, RadioGroup, Textarea, Select } from '@credalent/ui';
import { startTransition, useActionState, useState, type FormEvent } from 'react';
import type { CredentialState, ReviewState } from '../domain/review.ts';

// The two forms a person fills on the profile. Deviations: no artboard draws "Review work sample" (AIV-P2-114) or the
// details of an assessment or certificate (AIV-P1-561); both follow DESIGN.md Forms with the shared Field, RadioGroup,
// Textarea and Checkbox, folded away until opened, and each is a native form posting to a server action.
// Submitted by hand, not as `action`: React 19 resets an action's form even when the action refuses, which would erase
// what the person typed.

export type ReviewAction = (state: ReviewState, form: FormData) => Promise<ReviewState>;
export type CredentialAction = (state: CredentialState, form: FormData) => Promise<CredentialState>;

const keeping = (post: (form: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  startTransition(() => post(form));
};

const summary = 'inline-flex min-h-11 cursor-pointer items-center text-meta underline underline-offset-2';

export function ReviewForm({
  action,
  levelNeeded,
  anchor,
  disclosureAllowed,
}: {
  action: ReviewAction;
  /** The level the job needs and its description from the scoring guide (AIV-P2-129); null when it has none. */
  levelNeeded: number | null;
  anchor: string | null;
  disclosureAllowed: boolean;
}) {
  const t = useTranslations('candidateProfile.review');
  const tForm = useTranslations('forms');
  const ratings = useTranslations('scorecard.ratings');
  const [state, post, pending] = useActionState<ReviewState, FormData>(action, { status: 'idle' });
  const [rating, setRating] = useState('');
  return (
    <details>
      <summary className={summary}>{t('open')}</summary>
      <form onSubmit={keeping(post)} className="flex flex-col gap-3">
        {levelNeeded !== null && (
          <p className="text-meta text-text-2">
            {anchor ? t('anchor', { level: levelNeeded, text: anchor }) : t('needed', { level: levelNeeded })}
          </p>
        )}
        {disclosureAllowed && <p className="text-meta text-text-2">{t('aiNeverLowers')}</p>}
        <RadioGroup
          legend={t('rating')}
          name="rating"
          value={rating}
          onValueChange={setRating}
          options={REVIEW_RATINGS.map((value) => ({ value, label: ratings(value) }))}
        />
        <Field label={t('quote')} help={t('quoteHint')} error={state.status === 'quote' ? t('quoteError') : undefined}>
          {(control) => <Textarea {...control} name="quote" rows={2} maxLength={QUOTE_MAX} required />}
        </Field>
        <Field label={t('note')} error={state.status === 'note' ? t('noteError') : undefined}>
          {(control) => <Textarea {...control} name="note" rows={2} maxLength={1000} required />}
        </Field>
        <Button aria-label={t('save')} type="submit" className="self-start" aria-busy={pending || undefined}>
          {tForm('save')}
        </Button>
        <output className="block text-meta empty:hidden">
          {(state.status === 'rating' || state.status === 'reviewed' || state.status === 'failed') && (
            <span className="text-err-text">{t(`errors.${state.status}`)}</span>
          )}
        </output>
      </form>
    </details>
  );
}

export function CredentialForm({
  action,
  certificate,
  claims,
}: {
  action: CredentialAction;
  certificate: boolean;
  /** The candidate's claims the issuer's record may support, one at most. */
  claims: { id: string; text: string }[];
}) {
  const t = useTranslations('candidateProfile.credential');
  const tForm = useTranslations('forms');
  const [state, post, pending] = useActionState<CredentialState, FormData>(action, { status: 'idle' });
  return (
    <details className="w-full">
      <summary className={summary}>{t('open')}</summary>
      <form onSubmit={keeping(post)} className="flex flex-col gap-3">
        <Field label={t(certificate ? 'issuer' : 'provider')}>
          {(control) => <Input {...control} name="issuer" maxLength={200} required />}
        </Field>
        <Field label={t(certificate ? 'name' : 'measured')}>
          {(control) => <Input {...control} name="name" maxLength={200} required />}
        </Field>
        <Field label={t('date')}>{(control) => <Input {...control} type="date" name="awardedOn" />}</Field>
        {certificate && (
          <>
            <Field label={t('verificationUrl')} error={state.status === 'link' ? t('errors.link') : undefined}>
              {(control) => <Input {...control} type="url" name="verificationUrl" maxLength={2048} />}
            </Field>
            <Checkbox className="min-h-11" name="confirmed" label={t('confirmed')} />
            {claims.length > 0 && (
              <Field label={t('supports')}>
                {(control) => (
                  <Select {...control} name="supportsItemId" defaultValue="">
                    <option value="">{t('supportsNone')}</option>
                    {claims.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.text}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
          </>
        )}
        <Button aria-label={t('save')} type="submit" className="self-start" aria-busy={pending || undefined}>
          {tForm('save')}
        </Button>
        <output className="block text-meta empty:hidden">
          {state.status === 'saved' && t('saved')}
          {(state.status === 'details' || state.status === 'confirmed' || state.status === 'failed') && (
            <span className="text-err-text">{t(`errors.${state.status}`)}</span>
          )}
        </output>
      </form>
    </details>
  );
}
