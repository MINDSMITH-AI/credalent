'use client';

// Deviation (AIV-P2-221): the header has the side menu's Workspaces icon (A-Notify), not APlanFeatures' older building.
import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, Card, FieldError, Input, Note, StatusBadge } from '@credalent/ui';
import { useId, useRef } from 'react';
import { firstDraft, type FeatureRow, type FormField, type SubscriptionFormView } from '../domain/subscriptions.ts';
import { opsNavIcons } from './opsNavIcons.tsx';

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
 * - Every feature of the master is a row, not the five drawn, under the master's own labels (the board draws "Members";
 *   its invoice line's "Live assistant" and the ticket's "Recruiter seats" are not labels of the master).
 * - "Agreed for 3 months" is a date field and a warn chip "Agreed until" with that day, with the shared chip's icon: an
 *   override always ends on a day (the ticket), no list of lengths is drawn, and a status colour never stands alone.
 * - "Added" is that chip inside a button, so the add-on can be taken off again (the board draws no way back).
 * - A limit or quota the plan holds no value for reads "Not set" and can still be agreed (ADR-023 point 10); the board
 *   draws no such row. Unlimited Members and Live jobs read "Any" and "Unlimited", as the Plans list does.
 * - Any row can have "Agree a change" (the board draws one value box for Members): the same control for every feature. A
 *   switch is turned the other way from the plan; a limit or quota takes a number. Seats paid for stay the Members field
 *   above; an agreed Members value here changes no price.
 * - The panel is the shared inset Card, so its outline is the plain border, not the board's strong one (AIV-P1-505).
 * - "What changes on the next invoice" is in the preview, not under the table, its total not in bold: the server computes
 *   it, and the sentence is one translated string.
 */
export function WhatTheyGet({ rows, values, onToggleAddOn, onOverride, name, planName, error }: Props) {
  const t = useTranslations('ops.subscriptions.extras');
  const format = useFormatter();
  const base = useId();
  // "Agree a change" and "Remove" unmount themselves: the control that takes their place gets the keyboard focus.
  const focusNext = useRef<string | null>(null);
  const focusWhen = (id: string) => (element: HTMLElement | null) => {
    if (!element || focusNext.current !== id) return;
    focusNext.current = null;
    element.focus();
  };
  if (rows.length === 0 || !planName) return null;
  const day = (iso: string) => format.dateTime(new Date(`${iso}T00:00:00Z`), 'fullDate');

  const sub = ({ gives }: FeatureRow) =>
    gives.kind === 'limit' || gives.kind === 'quota'
      ? [
          t(`sub.${gives.kind}`, { count: gives.value }),
          // Evidence checks: what happens above the quota (AIV-P5-081).
          ...(gives.overage === undefined
            ? []
            : [gives.overage ? t('sub.overage', { price: money(gives.overage) }) : t('sub.waits')]),
        ].join(' · ')
      : gives.kind === 'addon'
        ? t('sub.addon', { price: money(gives.price) })
        : t(`sub.${gives.kind}`, { plan: planName });
  const gives = ({ gives: value }: FeatureRow) =>
    value.kind === 'limit' || value.kind === 'quota' ? format.number(value.value) : t(`gives.${value.kind}`);

  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <h3 id={`${base}-lab`} className="text-card text-text">
        {t('title')}
      </h3>
      {error('extras') && (
        // A refusal of the whole block has no one control: the form focuses the message itself.
        <div role="alert" data-invalid tabIndex={-1}>
          <FieldError id={`${base}-error`}>{error('extras')}</FieldError>
        </div>
      )}
      <Card tone="inset" flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-subtle px-4 py-3">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-4 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            {opsNavIcons.workspaces}
          </svg>
          <p id={`${base}-title`} className="text-body font-bold text-text">
            {name ? `${name} · ${planName}` : planName}
          </p>
          <p className="ms-auto text-meta text-text-2">{t('caption')}</p>
        </div>
        <div className="overflow-x-auto">
          <table aria-labelledby={`${base}-lab ${base}-title`} className="w-full">
            <thead>
              <tr className="bg-surface-subtle text-meta text-text-2">
                <th scope="col" className="px-4 py-2 text-start font-bold">
                  {t('columns.feature')}
                </th>
                <th scope="col" className="px-4 py-2 text-end font-bold">
                  {t('columns.plan')}
                </th>
                <th scope="col" className="px-4 py-2 text-end font-bold">
                  {t('columns.customer')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const draft = values.overrides[row.key];
                const added = values.addOns.includes(row.key);
                const problem = error(`override:${row.key}`);
                const errorId = `${base}-${row.key}-error`;
                const invalid = problem ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
                const paidSeats =
                  row.key === 'core.members' && row.gives.kind === 'limit' && Number(values.members) > row.gives.value;
                return (
                  <tr key={row.key} className="border-t border-border align-middle">
                    <th scope="row" className="px-4 py-3 text-start font-normal">
                      <span className="block text-body font-bold text-text">{row.label}</span>
                      <span className="block text-meta text-text-2">{sub(row)}</span>
                    </th>
                    <td className="px-4 py-3 text-end font-mono text-body text-text-2">{gives(row)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {row.gives.kind === 'addon' && !draft && (
                          <Button
                            type="button"
                            variant={added ? 'ghost' : 'secondary'}
                            aria-label={t(added ? 'added' : 'add', { label: row.label })}
                            onClick={() => onToggleAddOn(row.key)}
                          >
                            {added ? <StatusBadge status="supported" label={t('addedShort')} /> : t('addShort')}
                          </Button>
                        )}
                        {!draft && !added && (
                          <>
                            <span className="text-meta text-text-2">{paidSeats ? values.members : t('fromPlan')}</span>
                            <Button
                              ref={focusWhen(`agree:${row.key}`)}
                              type="button"
                              variant="ghost"
                              aria-label={t('agreeFor', { label: row.label })}
                              onClick={() => {
                                focusNext.current = `draft:${row.key}`;
                                onOverride(row.key, firstDraft(row));
                              }}
                            >
                              {t('agree')}
                            </Button>
                          </>
                        )}
                        {draft && (
                          <>
                            {row.numeric ? (
                              <Input
                                ref={focusWhen(`draft:${row.key}`)}
                                aria-label={t('value', { label: row.label })}
                                inputMode="numeric"
                                className="w-24 text-end"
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
                                ref={row.numeric ? undefined : focusWhen(`draft:${row.key}`)}
                                type="date"
                                aria-label={t('untilFor', { label: row.label })}
                                value={draft.endsOn}
                                onChange={(e) => onOverride(row.key, { ...draft, endsOn: e.target.value })}
                                {...invalid}
                              />
                            </label>
                            {draft.endsOn && (
                              <StatusBadge status="needsValidation" label={t('agreed', { date: day(draft.endsOn) })} />
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              aria-label={t('removeFor', { label: row.label })}
                              onClick={() => {
                                focusNext.current = `agree:${row.key}`;
                                onOverride(row.key, null);
                              }}
                            >
                              {t('remove')}
                            </Button>
                          </>
                        )}
                      </div>
                      {problem && (
                        <div role="alert" className="text-end">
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
      </Card>
      <Note>{t('note')}</Note>
    </div>
  );
}
