'use client';

import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, DataTable, Dialog, DialogFooter, Field, Input, Note, Select, Textarea, onePress } from '@credalent/ui';
import { useEffect, useRef } from 'react';
import {
  COST_FIELDS,
  GOAL_FIELDS,
  isMoney,
  MAX_REASON_LENGTH,
  SPEND_FIELDS,
  type FieldId,
  type MonthFormActions,
} from '../domain/monthForm.ts';

export function MonthForm({ form }: { form: MonthFormActions }) {
  const t = useTranslations('ops.business.profit.form');
  const tForm = useTranslations('forms');
  const format = useFormatter();
  const { draft, errors, preview, busy, failure } = form;
  const body = useRef<HTMLFormElement>(null);
  // A refusal moves focus to the first field it marks.
  useEffect(() => {
    if (Object.keys(errors).length > 0) body.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  const monthName = (month: string) => format.dateTime(new Date(`${month}-01`), 'monthYear');
  const figure = (id: FieldId, value: number | null) =>
    value === null
      ? t('notEntered')
      : isMoney(id)
        ? formatMoney({ amountMinor: value, currency: 'AED' }, defaultLocale)
        : format.number(value);
  const label = (id: FieldId) => t(`fields.${id}`);
  const error = (id: FieldId | 'month' | 'reason') => (errors[id] ? t(`errors.${errors[id]}`) : undefined);

  const group = (legend: string, help: string, ids: readonly FieldId[]) => (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-label font-bold text-text">{legend}</legend>
      <p className="mb-2 text-meta text-text-2">{help}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {ids.map((id) => (
          <Field key={id} label={label(id)} error={error(id)}>
            {(control) => (
              <Input
                {...control}
                inputMode={id === 'bank' || id === 'goals.profitMinor' ? 'text' : 'decimal'}
                autoComplete="off"
                value={draft.values[id]}
                onChange={(event) => form.onValue(id, event.target.value)}
              />
            )}
          </Field>
        ))}
      </div>
    </fieldset>
  );

  return (
    <Dialog
      title={t('title')}
      description={preview ? t('previewAbout', { month: monthName(draft.month) }) : t('about')}
      closeLabel={t('close')}
      closeDisabled={busy}
      open={form.open}
      onOpenChange={form.onOpenChange}
      trigger={<Button variant="primary">{t('open')}</Button>}
    >
      <form
        ref={body}
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (preview) form.onSave();
          else form.onReview();
        }}
      >
        {form.example && (
          <Note tone="warn" lead={t('exampleLead')}>
            {t('example')}
          </Note>
        )}
        {preview ? (
          <DataTable
            caption={t('changes')}
            columns={[
              { id: 'figure', header: t('figure'), cell: (row) => label(row.id) },
              { id: 'before', header: t('before'), numeric: true, cell: (row) => figure(row.id, row.before) },
              { id: 'after', header: t('after'), numeric: true, cell: (row) => figure(row.id, row.after) },
            ]}
            rows={preview}
            getRowId={(row) => row.id}
            emptyMessage={t('noChanges')}
          />
        ) : (
          <>
            <Field label={t('month')} error={error('month')}>
              {(control) => (
                <Select {...control} value={draft.month} onChange={(event) => form.onMonth(event.target.value)}>
                  {form.monthOptions.map((month) => (
                    <option key={month} value={month}>
                      {monthName(month)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {group(t('costs'), t('costsHelp'), COST_FIELDS)}
            {group(t('bankGroup'), t('bankHelp'), ['bank'])}
            {group(t('spend'), t('spendHelp'), SPEND_FIELDS)}
            {group(t('goals'), t('goalsHelp'), GOAL_FIELDS)}
            <Field label={t('reason')} help={t('reasonHelp')} error={error('reason')}>
              {(control) => (
                <Textarea
                  {...control}
                  rows={2}
                  maxLength={MAX_REASON_LENGTH}
                  value={draft.reason}
                  onChange={(event) => form.onReason(event.target.value)}
                />
              )}
            </Field>
          </>
        )}
        <DialogFooter>
          <p role="alert" className="w-full text-meta font-bold text-err-text empty:hidden">
            {failure ? t(`failures.${failure}`) : Object.keys(errors).length > 0 ? t('check') : null}
          </p>
          {preview ? (
            <>
              <Button type="button" key="back" disabled={busy} onClick={form.onBack}>
                {t('back')}
              </Button>
              {/* Keyed apart from "Review", so its click can never become this submit. */}
              <Button
                type="submit"
                key="save"
                variant="primary"
                disabled={busy || (preview.length === 0 && !form.example)}
                // The review needs no server, so this can be under the pointer before a double click ends (AIV-P1-767).
                {...onePress()}
              >
                {busy ? t('saving') : tForm('save')}
              </Button>
            </>
          ) : (
            <Button type="submit" key="review" variant="primary">
              {t('review')}
            </Button>
          )}
        </DialogFooter>
      </form>
    </Dialog>
  );
}
