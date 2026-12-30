'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Field, FormFooter, IconButton, Input, Select, SuccessBanner } from '@credalent/ui';
import { Plus, Trash2 } from 'lucide-react';
import type { InvoicePaper } from '../domain/invoicePaper.ts';
import {
  aed,
  INVOICE_TERMS,
  lineOf,
  MAX_LINE_NAME,
  MAX_QUANTITY,
  MAX_UNIT_MINOR,
  type InvoiceDocument,
  type InvoiceTerms,
} from '../domain/invoices.ts';
import type { InvoiceEditorView } from '../domain/invoiceViews.ts';
import { InvoiceRefusalText } from './InvoiceActions.tsx';

/**
 * A draft's form (AIV-P5-049), the left of artboards A-InvoiceNew and A-InvoiceRC. Deviations, each with its reason (also in the PR body):
 * - No issue date field: the issue day is the day it is sent, so a tax invoice is never dated before it exists.
 * - The customer is chosen before the draft is made (StartInvoice), and its billing country and VAT show in the billing
 *   details card, not as a "VAT:" line under a picker.
 * - A subscription's lines and their period are not typed: they come from what the customer holds. A draft with no
 *   subscription lines has its period typed.
 * - Payment status is not a switch here: "Mark as paid" is an action on a sent invoice (AIV-P5-051).
 * - The due day shown is the one it gets if it is sent today.
 * - Payment terms are the shared Select, not three buttons, and the section titles have no numbers, as in every other
 *   console form. No "Or pay by card" link on the page it prints: payment is by bank transfer (ADR-032 point 6).
 * - On the page it prints, a reverse-charge line's VAT reads "None", and the totals keep every invoice's words ("Subtotal",
 *   "Total due"), not the board's "Before VAT" and "Total".
 * - Save and Cancel are in the console's bottom bar and show once something changed; Send is then not the primary.
 */
export function InvoiceEditor({
  invoice,
  paper,
  view,
}: {
  invoice: InvoiceDocument;
  /** The preview's words, for the subscription lines' names. */
  paper: InvoicePaper;
  view: InvoiceEditorView;
}) {
  const t = useTranslations('ops.invoices.form');
  const own = invoice.lines.filter((line) => line.kind !== 'manual');
  const { draft } = view;
  return (
    <form
      ref={view.formRef}
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        view.onSave();
      }}
    >
      <Card title={t('lines')} level={2}>
        {own.length === 0 ? (
          <p className="text-body text-text-2">{t('noLines')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {own.map((line, i) => (
              <li key={line.id} className="flex items-baseline justify-between gap-4 py-2">
                <span>
                  <span className="font-bold">{paper.rows[i]?.title}</span>
                  <span className="block text-meta text-text-2">{paper.rows[i]?.detail}</span>
                </span>
                <span className="whitespace-nowrap tabular-nums">
                  {t('times', { quantity: line.quantity, unit: aed(line.unitMinor) })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={t('manual')} level={2}>
        <div className="flex flex-col items-start gap-4">
          {draft.lines.map((line, i) => {
            const typed = lineOf(line);
            const name = line.name.trim() || t('lineN', { n: i + 1 });
            return (
              <Card key={line.key} as="fieldset" tone="inset" legend={name} className="w-full">
                <div className="flex flex-col gap-3">
                  <Field label={t('name')} error={view.lineErrors[i]?.name && t('lineNameError')}>
                    {(control) => (
                      <Input
                        {...control}
                        maxLength={MAX_LINE_NAME}
                        value={line.name}
                        onChange={(e) => view.onLineChange(line.key, 'name', e.target.value)}
                      />
                    )}
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field
                      label={t('quantity')}
                      error={view.lineErrors[i]?.quantity && t('lineQuantityError', { max: MAX_QUANTITY })}
                    >
                      {(control) => (
                        <Input
                          {...control}
                          inputMode="numeric"
                          value={line.quantity}
                          onChange={(e) => view.onLineChange(line.key, 'quantity', e.target.value)}
                        />
                      )}
                    </Field>
                    <Field
                      label={t('unit')}
                      error={view.lineErrors[i]?.unit && t('lineUnitError', { max: MAX_UNIT_MINOR / 100 })}
                    >
                      {(control) => (
                        <Input
                          {...control}
                          inputMode="decimal"
                          value={line.unit}
                          onChange={(e) => view.onLineChange(line.key, 'unit', e.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="tabular-nums">
                      {t('amount')} {typed && aed(typed.quantity * typed.unitMinor)}
                    </span>
                    <IconButton
                      label={t('removeLine', { name })}
                      icon={<Trash2 aria-hidden="true" className="size-4" />}
                      onClick={() => view.onRemoveLine(line.key)}
                    />
                  </div>
                </div>
              </Card>
            );
          })}
          <Button variant="secondary" onClick={view.onAddLine}>
            <Plus aria-hidden="true" className="size-4" />
            {t('addLine')}
          </Button>
        </div>
      </Card>
      <Card title={t('period')} level={2}>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['periodFrom', 'periodTo'] as const).map((field) => (
            <Field
              key={field}
              label={t(field === 'periodFrom' ? 'from' : 'to')}
              error={field === 'periodTo' && view.periodError && t('periodError')}
            >
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  disabled={own.length > 0}
                  value={draft[field]}
                  onChange={(e) => view.onPeriodChange(field, e.target.value)}
                />
              )}
            </Field>
          ))}
          {own.length > 0 && <p className="text-meta text-text-2 sm:col-span-2">{t('fixedPeriod')}</p>}
          <Field label={t('terms')}>
            {(control) => (
              <Select
                {...control}
                value={String(draft.termsDays)}
                onChange={(e) => view.onTermsChange(Number(e.target.value) as InvoiceTerms)}
              >
                {INVOICE_TERMS.toReversed().map((days) => (
                  <option key={days} value={days}>
                    {t('termsName', { days })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </Card>
      <SuccessBanner>{view.saved && t('saved')}</SuccessBanner>
      <InvoiceRefusalText refusal={view.refusal} />
      {view.dirty && (
        <FormFooter
          unsaved={t('unsaved')}
          cancel={
            <Button variant="ghost" onClick={view.onCancel}>
              {t('cancel')}
            </Button>
          }
          main={
            <Button type="submit" variant="primary" disabled={view.saving}>
              {t(view.saving ? 'saving' : 'save')}
            </Button>
          }
        />
      )}
    </form>
  );
}
