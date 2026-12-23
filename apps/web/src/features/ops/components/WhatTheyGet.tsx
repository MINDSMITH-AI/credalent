'use client';

import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, FieldError, Input } from '@credalent/ui';
import { useId } from 'react';
import { firstDraft, type FeatureRow, type FormField, type SubscriptionFormView } from '../domain/subscriptions.ts';

type Props = Pick<SubscriptionFormView, 'rows' | 'values' | 'onToggleAddOn' | 'onOverride'> & {
  name: string | null;
  planName: string | null;
  error: (field: FormField) => string | undefined;
};

// shortcut: English only, as the form's other money.
const money = (m: { amountMinor: number; currency: 'AED' }) => formatMoney(m, defaultLocale);

/**
 * "What they get" (AIV-P5-041), from artboard 5.3 (APlanFeatures): the plan's value of every feature, the add-ons this
 * customer takes and the values agreed for them until a date. Deviations, each with its reason:
 * - Every feature of the master is a row, not the five drawn, under the master's own labels ("Members", "Live interview
 *   assistant": the board's "Recruiter seats" and "Live assistant" are not keys or labels of the master).
 * - "Agreed for 3 months" is a date field, "Agreed until", and a chip-like line with that day: an override always ends on
 *   a day (the ticket), and no list of lengths is drawn.
 * - Any row can have "Agree a change" (the board draws one value box for Members): the same control for every feature. A
 *   switch is turned the other way from the plan; a limit or quota takes a number. Seats paid for stay the Members field
 *   above; an agreed Members value here changes no price.
 * - "What changes on the next invoice" is in the preview, not under the table: the server computes it.
 */
export function WhatTheyGet({ rows, values, onToggleAddOn, onOverride, name, planName, error }: Props) {
  const t = useTranslations('ops.subscriptions.extras');
  const format = useFormatter();
  const base = useId();
  if (rows.length === 0 || !planName) return null;
  const day = (iso: string) => format.dateTime(new Date(`${iso}T00:00:00Z`), 'fullDate');

  const sub = ({ gives }: FeatureRow) =>
    gives.kind === 'limit' || gives.kind === 'quota'
      ? t(`sub.${gives.kind}`, { count: gives.value })
      : gives.kind === 'addon'
        ? t('sub.addon', { price: money(gives.price) })
        : t(`sub.${gives.kind}`, { plan: planName });
  const gives = ({ gives: value }: FeatureRow) =>
    value.kind === 'limit' || value.kind === 'quota' ? format.number(value.value) : t(`gives.${value.kind}`);

  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <h3 id={`${base}-title`} className="text-card text-text">
        {name ? t('titleFor', { name, plan: planName }) : t('title')}
      </h3>
      {error('extras') && (
        <div role="alert">
          <FieldError id={`${base}-error`}>{error('extras')}</FieldError>
        </div>
      )}
      <div className="overflow-x-auto">
        <table aria-labelledby={`${base}-title`} className="w-full text-start">
          <thead>
            <tr className="text-meta text-text-2">
              <th scope="col" className="py-1 pe-4 text-start font-normal">
                {t('columns.feature')}
              </th>
              <th scope="col" className="py-1 pe-4 text-start font-normal">
                {t('columns.plan')}
              </th>
              <th scope="col" className="py-1 text-start font-normal">
                {t('columns.customer')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const draft = values.overrides[row.key];
              const added = values.addOns.includes(row.key);
              const problem = error(`override:${row.key}`);
              const number = row.gives.kind === 'limit' || row.gives.kind === 'quota';
              const errorId = `${base}-${row.key}-error`;
              const invalid = problem ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
              const paidSeats = row.key === 'core.members' && number && Number(values.members) > Number(gives(row));
              return (
                <tr key={row.key} className="border-t border-border align-top">
                  <th scope="row" className="py-2 pe-4 text-start font-normal">
                    <span className="block text-body font-bold text-text">{row.label}</span>
                    <span className="block text-meta text-text-2">{sub(row)}</span>
                  </th>
                  <td className="py-2 pe-4 font-mono text-body text-text">{gives(row)}</td>
                  <td className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {row.gives.kind === 'addon' && !draft && (
                        <Button
                          type="button"
                          variant="secondary"
                          aria-label={t(added ? 'added' : 'add', { label: row.label })}
                          onClick={() => onToggleAddOn(row.key)}
                        >
                          {t(added ? 'addedShort' : 'addShort')}
                        </Button>
                      )}
                      {!draft && !added && (
                        <>
                          <span className="text-meta text-text-2">{paidSeats ? values.members : t('fromPlan')}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            aria-label={t('agreeFor', { label: row.label })}
                            onClick={() => onOverride(row.key, firstDraft(row))}
                          >
                            {t('agree')}
                          </Button>
                        </>
                      )}
                      {draft && (
                        <>
                          {number ? (
                            <Input
                              aria-label={t('value', { label: row.label })}
                              inputMode="numeric"
                              className="w-24"
                              value={draft.value}
                              onChange={(e) => onOverride(row.key, { ...draft, value: e.target.value })}
                              {...invalid}
                            />
                          ) : (
                            <span className="text-body text-text">{t(draft.value === 'off' ? 'off' : 'on')}</span>
                          )}
                          <label className="flex items-center gap-2 text-meta text-text-2">
                            {t('until')}
                            <Input
                              type="date"
                              aria-label={t('untilFor', { label: row.label })}
                              value={draft.endsOn}
                              onChange={(e) => onOverride(row.key, { ...draft, endsOn: e.target.value })}
                              {...invalid}
                            />
                          </label>
                          {draft.endsOn && (
                            <span className="text-meta text-text-2">{t('agreed', { date: day(draft.endsOn) })}</span>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            aria-label={t('removeFor', { label: row.label })}
                            onClick={() => onOverride(row.key, null)}
                          >
                            {t('remove')}
                          </Button>
                        </>
                      )}
                    </div>
                    {problem && (
                      <div role="alert">
                        <FieldError id={errorId}>{problem}</FieldError>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-meta text-text-2">{t('note')}</p>
    </div>
  );
}
