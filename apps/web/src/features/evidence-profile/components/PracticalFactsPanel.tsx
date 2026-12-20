'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Checkbox, Dialog, DialogFooter, Field, FieldError, Input, Label, Select } from '@credalent/ui';
import { useId } from 'react';
import {
  FACT_ROWS,
  LOCATION_MAX,
  noneGiven,
  NOTICE_MAX_DAYS,
  RIGHT_TO_WORK,
  SALARY_CURRENCIES,
  SHIFTS,
  type FactsView,
  type PracticalFactsData,
} from '../domain/practicalFacts.ts';

// AIV-P2-163: "Practical facts" on the candidate evidence profile, with "Add practical facts" / "Edit practical facts".
// Neither the panel nor its dialog is drawn on the profile's artboard (CandidateNew.dc.html, nor AIV-P1-264's
// SimpleCandidate); the owner is asked to add them to the canvas. Deviations, each for this ticket or a rule:
// - a card in the profile's left column under "Notes", in the style of that card (the shared Card, the section heading,
//   14 px body), with one row per fact: its value or "Not given", and who gave it;
// - the salary against the job's band is a row of its own, in words, in ink: never a colour, a score or a filter;
// - the button is secondary: the profile keeps its one primary action (DESIGN.md), and the dialog's Save is its own;
// - hiring owners and interviewers on the job read the panel and get no button (the server refuses their save, 403).

// The schema's messages are keys of this catalogue (domain/practicalFacts.ts in @credalent/intake); the typed keys'
// union is too large to narrow a string to.
const message = (t: ReturnType<typeof useTranslations>, key: string) => (t as unknown as (key: string) => string)(key);

export function PracticalFactsPanel({ data, view }: { data: PracticalFactsData; view: FactsView }) {
  const t = useTranslations('applicationFacts');
  const { facts } = data;
  const empty = noneGiven(facts);
  const value = (row: (typeof FACT_ROWS)[number]): string | null => {
    if (!facts) return null;
    switch (row) {
      case 'salary':
        return (
          facts.salary &&
          t('salaryValue', {
            currency: facts.salary.currency,
            min: facts.salary.minMinor / 100,
            max: facts.salary.maxMinor / 100,
          })
        );
      case 'negotiable':
      case 'canWorkFromJobLocation':
        return facts[row] === null ? null : t(facts[row] ? 'yes' : 'no');
      case 'noticeDays':
        return facts.noticeDays === null ? null : t('noticeValue', { days: facts.noticeDays });
      case 'rightToWork':
        return facts.rightToWork && t(`rightToWorkValues.${facts.rightToWork}`);
      case 'location':
        return facts.location;
      case 'shifts':
        return facts.shifts.length ? facts.shifts.map((s) => t(`shiftValues.${s}`)).join(', ') : null;
    }
  };
  return (
    <Card>
      <section aria-labelledby="facts" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="facts" className="font-display text-section text-text">
            {t('title')}
          </h2>
          <p className="text-meta text-text-2">{t('hint')}</p>
        </div>
        {empty ? (
          <p className="text-body text-text-2">{data.canEdit ? t('empty') : t('emptyReadOnly')}</p>
        ) : (
          <dl className="grid gap-x-4 gap-y-2 text-body sm:grid-cols-[minmax(0,14rem)_1fr]">
            {FACT_ROWS.map((row) => {
              const shown = value(row);
              const source = facts?.sources[row]?.source;
              return (
                <div key={row} className="contents">
                  <dt className="text-text-2">{t(`rows.${row}`)}</dt>
                  <dd className="wrap-anywhere text-text">
                    {shown === null
                      ? t('notGiven')
                      : source
                        ? t('valueFrom', { value: shown, source: t(`sources.${source}`) })
                        : shown}
                  </dd>
                </div>
              );
            })}
            <dt className="text-text-2">{t('rows.band')}</dt>
            <dd className="text-text">{t(`band.${data.band}`)}</dd>
          </dl>
        )}
        {data.canEdit && <FactsDialog view={view} label={empty ? t('add') : t('edit')} />}
      </section>
    </Card>
  );
}

function FactsDialog({ view, label }: { view: FactsView; label: string }) {
  const t = useTranslations('applicationFacts');
  const tAll = useTranslations();
  const id = useId();
  const { register, errors } = view;
  const error = (field: keyof FactsView['errors']) => {
    const key = errors[field];
    return key && message(tAll, key);
  };
  const yesNo = (
    <>
      <option value="">{t('notGiven')}</option>
      <option value="yes">{t('yes')}</option>
      <option value="no">{t('no')}</option>
    </>
  );
  return (
    <Dialog
      open={view.open}
      onOpenChange={view.onOpenChange}
      title={label}
      description={t('hint')}
      closeLabel={t('close')}
      closeDisabled={view.pending}
      trigger={<Button className="self-start">{label}</Button>}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void view.onSubmit();
        }}
      >
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-label text-text">{t('fields.salary')}</legend>
          <div className="flex flex-wrap gap-2">
            <span className="flex min-w-28 flex-1 flex-col gap-1">
              <Label htmlFor={`${id}-min`}>{t('fields.salaryMin')}</Label>
              <Input
                id={`${id}-min`}
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={errors.salary ? true : undefined}
                aria-describedby={errors.salary ? `${id}-salary-error` : undefined}
                {...register('salary.min')}
              />
            </span>
            <span className="flex min-w-28 flex-1 flex-col gap-1">
              <Label htmlFor={`${id}-max`}>{t('fields.salaryMax')}</Label>
              <Input
                id={`${id}-max`}
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={errors.salary ? true : undefined}
                aria-describedby={errors.salary ? `${id}-salary-error` : undefined}
                {...register('salary.max')}
              />
            </span>
            <span className="flex min-w-24 flex-col gap-1">
              <Label htmlFor={`${id}-currency`}>{t('fields.currency')}</Label>
              <Select id={`${id}-currency`} {...register('salary.currency')}>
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
        <Field label={t('fields.negotiable')} error={error('negotiable')}>
          {(control) => (
            <Select {...control} {...register('negotiable')}>
              {yesNo}
            </Select>
          )}
        </Field>
        <Field label={t('fields.noticeDays')} help={t('fields.noticeHint')} error={error('noticeDays')}>
          {(control) => (
            <Input
              {...control}
              inputMode="numeric"
              autoComplete="off"
              maxLength={String(NOTICE_MAX_DAYS).length}
              {...register('noticeDays')}
            />
          )}
        </Field>
        <Field label={t('fields.rightToWork')} error={error('rightToWork')}>
          {(control) => (
            <Select {...control} {...register('rightToWork')}>
              <option value="">{t('notGiven')}</option>
              {RIGHT_TO_WORK.map((r) => (
                <option key={r} value={r}>
                  {t(`rightToWorkValues.${r}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('fields.location')} error={error('location')}>
          {(control) => <Input {...control} autoComplete="off" maxLength={LOCATION_MAX} {...register('location')} />}
        </Field>
        <Field label={t('fields.canWorkFromJobLocation')} error={error('canWorkFromJobLocation')}>
          {(control) => (
            <Select {...control} {...register('canWorkFromJobLocation')}>
              {yesNo}
            </Select>
          )}
        </Field>
        <fieldset className="flex flex-col gap-1" aria-describedby={errors.shifts ? `${id}-shifts-error` : undefined}>
          <legend className="text-label text-text">{t('fields.shifts')}</legend>
          <div className="flex flex-wrap gap-x-6">
            {SHIFTS.map((s) => (
              <Checkbox key={s} label={t(`shiftValues.${s}`)} value={s} {...register('shifts')} />
            ))}
          </div>
          {errors.shifts && <FieldError id={`${id}-shifts-error`}>{error('shifts')}</FieldError>}
        </fieldset>
        <DialogFooter>
          {view.failed && (
            <p role="alert" className="w-full text-meta font-bold text-err-text">
              {t('failed')}
            </p>
          )}
          <Button type="button" onClick={() => view.onOpenChange(false)} disabled={view.pending}>
            {t('cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={view.pending}>
            {view.pending ? t('saving') : t('save')}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
