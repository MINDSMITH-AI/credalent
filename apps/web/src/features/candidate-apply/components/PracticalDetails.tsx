'use client';

import type { FactAsk } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { Checkbox, Field, FieldError, Input, Label, Select } from '@credalent/ui';
import {
  LOCATION_MAX,
  NOTICE_MAX_DAYS,
  RIGHT_TO_WORK,
  SALARY_CURRENCIES,
  SHIFTS,
} from '@/features/evidence-profile/domain/practicalFacts.ts';
import type { DetailsErrors, FactsDraft } from '../domain/practicalDetails.ts';

// AIV-P2-163: the candidate's "Practical details (optional)": on the apply page (every part) and as the request form's
// "Practical facts" block on the upload page (the parts the recruiter asks). Neither CApply*.dc.html nor Portal.dc.html
// draws it; the owner is asked to add it to the canvas. Deviations, each for this ticket or a rule:
// - every field says why it is asked, and the section says nothing here changes how her work is scored and leaving it
//   empty hides nothing (AGENTS.md 1.5, 1.6); never nationality, age, gender or a photo;
// - the controls are the shared 44 px fields of the candidate pages; yes or no is a select with "Not given", so a
//   field can be left empty;
// - errors name the field's rule, never the value (AGENTS.md 1.2).

// The schema's messages are keys of the whole catalogue (`applicationFacts.…`); the typed keys' union is too large.
type Translate = (key: string) => string;

export function PracticalDetails({
  id,
  draft,
  errors,
  onChange,
  asks,
  askLocation = true,
  disabled,
}: {
  id: string;
  draft: FactsDraft;
  errors: DetailsErrors;
  onChange: (draft: FactsDraft) => void;
  /** The parts to show, in this order of the form. */
  asks: readonly FactAsk[];
  /** False on the apply page, which asks where she is based in "About you". */
  askLocation?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations('candidate.details');
  const facts = useTranslations('applicationFacts');
  const all = useTranslations() as unknown as Translate;
  const error = (field: keyof FactsDraft) => (errors[field] ? all(errors[field]) : undefined);
  const set = <K extends keyof FactsDraft>(field: K, value: FactsDraft[K]) => onChange({ ...draft, [field]: value });
  const yesNo = (
    <>
      <option value="">{facts('notGiven')}</option>
      <option value="yes">{facts('yes')}</option>
      <option value="no">{facts('no')}</option>
    </>
  );
  return (
    <div className="flex flex-col gap-5">
      {asks.includes('salary') && (
        <>
          <fieldset className="flex flex-col gap-1.5" aria-describedby={`${id}-salary-why`}>
            <legend className="text-label text-text">{t('salary')}</legend>
            <p id={`${id}-salary-why`} className="text-meta text-text-2">
              {t('salaryWhy')}
            </p>
            <div className="flex flex-wrap gap-3">
              <span className="flex min-w-28 flex-1 flex-col gap-1">
                <Label htmlFor={`${id}-min`}>{facts('fields.salaryMin')}</Label>
                <Input
                  id={`${id}-min`}
                  inputMode="decimal"
                  autoComplete="off"
                  disabled={disabled}
                  aria-invalid={errors.salary ? true : undefined}
                  aria-describedby={errors.salary ? `${id}-salary-error` : undefined}
                  value={draft.salary.min}
                  onChange={(e) => set('salary', { ...draft.salary, min: e.target.value })}
                />
              </span>
              <span className="flex min-w-28 flex-1 flex-col gap-1">
                <Label htmlFor={`${id}-max`}>{facts('fields.salaryMax')}</Label>
                <Input
                  id={`${id}-max`}
                  inputMode="decimal"
                  autoComplete="off"
                  disabled={disabled}
                  aria-invalid={errors.salary ? true : undefined}
                  aria-describedby={errors.salary ? `${id}-salary-error` : undefined}
                  value={draft.salary.max}
                  onChange={(e) => set('salary', { ...draft.salary, max: e.target.value })}
                />
              </span>
              <span className="flex min-w-28 flex-col gap-1">
                <Label htmlFor={`${id}-currency`}>{facts('fields.currency')}</Label>
                <Select
                  id={`${id}-currency`}
                  disabled={disabled}
                  value={draft.salary.currency}
                  onChange={(e) =>
                    set('salary', { ...draft.salary, currency: e.target.value as FactsDraft['salary']['currency'] })
                  }
                >
                  {SALARY_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </span>
            </div>
            {errors.salary && <FieldError id={`${id}-salary-error`}>{error('salary')}</FieldError>}
          </fieldset>
          <Field label={facts('fields.negotiable')} error={error('negotiable')}>
            {(control) => (
              <Select
                {...control}
                disabled={disabled}
                value={draft.negotiable}
                onChange={(e) => set('negotiable', e.target.value as FactsDraft['negotiable'])}
              >
                {yesNo}
              </Select>
            )}
          </Field>
        </>
      )}
      {asks.includes('notice') && (
        <Field label={facts('fields.noticeDays')} help={t('noticeWhy')} error={error('noticeDays')}>
          {(control) => (
            <Input
              {...control}
              inputMode="numeric"
              autoComplete="off"
              disabled={disabled}
              maxLength={String(NOTICE_MAX_DAYS).length}
              value={draft.noticeDays}
              onChange={(e) => set('noticeDays', e.target.value)}
            />
          )}
        </Field>
      )}
      {asks.includes('rightToWork') && (
        <Field label={facts('fields.rightToWork')} help={t('rightToWorkWhy')} error={error('rightToWork')}>
          {(control) => (
            <Select
              {...control}
              disabled={disabled}
              value={draft.rightToWork}
              onChange={(e) => set('rightToWork', e.target.value as FactsDraft['rightToWork'])}
            >
              <option value="">{facts('notGiven')}</option>
              {RIGHT_TO_WORK.map((r) => (
                <option key={r} value={r}>
                  {facts(`rightToWorkValues.${r}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {asks.includes('location') && (
        <>
          {askLocation && (
            <Field label={t('location')} help={t('locationWhy')} error={error('location')}>
              {(control) => (
                <Input
                  {...control}
                  autoComplete="address-level2"
                  disabled={disabled}
                  maxLength={LOCATION_MAX}
                  value={draft.location}
                  onChange={(e) => set('location', e.target.value)}
                />
              )}
            </Field>
          )}
          <Field
            label={t('canWorkFromJobLocation')}
            help={askLocation ? undefined : t('locationWhy')}
            error={error('canWorkFromJobLocation')}
          >
            {(control) => (
              <Select
                {...control}
                disabled={disabled}
                value={draft.canWorkFromJobLocation}
                onChange={(e) => set('canWorkFromJobLocation', e.target.value as FactsDraft['canWorkFromJobLocation'])}
              >
                {yesNo}
              </Select>
            )}
          </Field>
        </>
      )}
      {asks.includes('shifts') && (
        <fieldset className="flex flex-col gap-1" aria-describedby={`${id}-shifts-why`}>
          <legend className="text-label text-text">{t('shifts')}</legend>
          <p id={`${id}-shifts-why`} className="text-meta text-text-2">
            {t('shiftsWhy')}
          </p>
          <div className="flex flex-wrap gap-x-6">
            {SHIFTS.map((s) => (
              <Checkbox
                key={s}
                label={facts(`shiftValues.${s}`)}
                disabled={disabled}
                checked={draft.shifts.includes(s)}
                onChange={(e) =>
                  set('shifts', e.target.checked ? [...draft.shifts, s] : draft.shifts.filter((x) => x !== s))
                }
              />
            ))}
          </div>
          {errors.shifts && <FieldError id={`${id}-shifts-error`}>{error('shifts')}</FieldError>}
        </fieldset>
      )}
    </div>
  );
}
