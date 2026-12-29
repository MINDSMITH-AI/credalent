'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Checkbox, Field, Input, SuccessBanner } from '@credalent/ui';
import { Download } from 'lucide-react';
import type { ReactNode } from 'react';
import { invoicePaper } from '../domain/invoicePaper.ts';
import { aed, atNoon, invoicePdfHref, stateOf, type InvoiceDocument } from '../domain/invoices.ts';
import type { InvoiceAction, InvoiceActionsView } from '../domain/invoiceViews.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

/** What went wrong, said where it was asked. */
export function InvoiceRefusalText({ refusal }: { refusal: string | null }) {
  const t = useTranslations('ops.invoices.refusals');
  if (!refusal) return null;
  return (
    <p role="alert" className="mt-4 text-body text-err-text">
      {t.has(refusal as 'other') ? t(refusal as 'other') : t('other')}
    </p>
  );
}

/**
 * What finance does with an invoice (AIV-P5-051, AIV-P5-069), from artboards A-InvoiceNew, A-InvoiceRC and ACreditNote. Deviations,
 * each with its reason (also in the PR body):
 * - Every action is a confirm dialog on the shared preview card: the artboards show the result of a press only.
 * - A credit note is a dialog on its invoice, not a page of its own; quantities can be typed, because #1381 credits part of
 *   a line. No draft of one, no fixed reasons and no choice of how it is settled: none is stored (money goes back
 *   outside Credalent, #1381), and the reason is for our own record, so it is not printed (ADR-032 point 11). The preview
 *   says the amounts; the A4 page of a note shows once it is issued.
 * - A reverse-charge draft cannot be sent yet: its wording waits for the tax adviser (AIV-P5-074), so Send says why.
 * - No line saying nothing changes until you confirm: the shared card does not say so (DESIGN.md).
 */
export function InvoiceActions({
  invoice,
  view,
  emailsOn,
  dirty,
}: {
  invoice: InvoiceDocument;
  view: InvoiceActionsView;
  /** Whether email leaves here; off, the page says the PDF must be sent by hand. */
  emailsOn: boolean;
  /** The draft has changes that are not saved: what would be sent is not what is on the page. */
  dirty: boolean;
}) {
  const t = useTranslations('ops.invoices');
  const all = useTranslations();
  const { paid, credit, undo, refusal } = view;
  const state = stateOf(invoice);
  const { buyer, seller, sendTo } = invoice;
  const who = { name: sendTo?.contactName ?? '', email: sendTo?.contactEmail ?? '' };
  const owed = aed(invoice.totalMinor - invoice.creditedMinor);
  const number = invoice.number ?? '';
  const paper = invoicePaper(invoice, all);

  const labels = (action: InvoiceAction, title: string, body: string) => ({
    open: t(`${action}.open`),
    title,
    body,
    confirm: t(`${action}.confirm`),
    pending: t(`${action}.pending`),
    cancel: t('dialog.cancel'),
    close: t('dialog.close'),
    failed: t('dialog.failed'),
    reason: t('dialog.reason'),
  });
  const dialog = (action: InvoiceAction) => ({
    open: view.open === action,
    onOpenChange: view.onOpenChange(action),
    done: null,
  });
  // Shown in the dialog that was refused, not behind it.
  const refused = <InvoiceRefusalText refusal={view.open ? refusal : null} />;
  const emailOff: ReactNode = !emailsOn && <p className="mt-4 text-text-2">{t('page.emailOff')}</p>;
  const said =
    view.done === 'send' || view.done === 'remind'
      ? t(`${view.done}.${emailsOn ? 'done' : 'doneOff'}`)
      : view.done && t(`${view.done}.done`);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start gap-2">
        {/* The server draws no PDF of an invoice whose legal wording is still a placeholder (#1363). */}
        {!paper.placeholder && (
          <a href={invoicePdfHref(invoice)} className={buttonClassName('secondary')}>
            <Download aria-hidden="true" className="size-4" />
            {t('page.download')}
          </a>
        )}
        {state === 'draft' && (
          <ReasonedChange
            {...dialog('send')}
            primary={!dirty}
            labels={labels(
              'send',
              t('send.title'),
              buyer
                ? t('send.body', {
                    total: aed(invoice.totalMinor),
                    ...who,
                    // The issue day is the day it is sent, so the due day counts from today.
                    due: new Date(atNoon(paid.today).getTime() + invoice.termsDays * 86_400_000),
                  })
                : t('page.noDetails'),
            )}
            // SAFETY: the server refuses a reverse-charge invoice. A draft made under one may be the UAE's by now, and only
            // Send prices it again, so the button is never the control.
            canConfirm={!dirty && buyer !== null && seller !== null && invoice.lines.length > 0}
            onConfirm={view.onSend}
          >
            <p className="mt-4">{number ? t('send.bodyKept', { number }) : t('send.bodyNumber')}</p>
            {!paper.placeholder && emailOff}
            {dirty && <p className="mt-4 font-bold">{t('send.saveFirst')}</p>}
            {!seller && <p className="mt-4 font-bold">{t('page.noSettings')}</p>}
            {invoice.lines.length === 0 && <p className="mt-4 font-bold">{t('refusals.no_lines')}</p>}
            {paper.placeholder && !refusal && <p className="mt-4 font-bold">{t('refusals.reverse_charge_wording')}</p>}
            {refused}
          </ReasonedChange>
        )}
        {state === 'overdue' && (
          <ReasonedChange
            {...dialog('remind')}
            labels={labels('remind', t('remind.title'), t('remind.body', { ...who, number, total: owed }))}
            canConfirm
            onConfirm={view.onRemind}
          >
            {emailOff}
            {refused}
          </ReasonedChange>
        )}
        {(state === 'sent' || state === 'overdue') && invoice.credited !== 'whole' && (
          <ReasonedChange
            {...dialog('paid')}
            primary
            labels={labels('paid', t('paid.title', { number }), t('paid.body', { total: owed }))}
            canConfirm={paid.ready}
            onConfirm={paid.onConfirm}
          >
            <div className="mt-4 flex flex-col gap-4">
              <Field label={t('paid.day')}>
                {(control) => (
                  <Input
                    {...control}
                    type="date"
                    max={paid.today}
                    value={paid.paidOn}
                    onChange={(e) => paid.onPaidOnChange(e.target.value)}
                  />
                )}
              </Field>
              <Field label={t('paid.reference')}>
                {(control) => (
                  <Input
                    {...control}
                    maxLength={100}
                    value={paid.reference}
                    onChange={(e) => paid.onReferenceChange(e.target.value)}
                  />
                )}
              </Field>
            </div>
            {refused}
          </ReasonedChange>
        )}
        {/* While a send can still be undone, Undo is the way back: no note is issued for what may be a draft again. */}
        {invoice.kind === 'invoice' && state !== 'draft' && invoice.credited !== 'whole' && !undo.offered && (
          <ReasonedChange
            {...dialog('credit')}
            labels={labels('credit', t('credit.title', { number }), t('credit.body'))}
            {...(credit.preview && {
              reason: { value: credit.reason, onChange: credit.onReasonChange, hint: t('credit.hint') },
            })}
            canConfirm={credit.ready}
            onConfirm={credit.onConfirm}
          >
            <div className="mt-4 flex flex-col items-start gap-4">
              <Checkbox
                label={t('credit.all')}
                checked={credit.all}
                onChange={(e) => credit.onAllChange(e.target.checked)}
              />
              {!credit.all &&
                invoice.lines.map((line, i) => {
                  const left = line.quantity - (invoice.creditedQuantities[line.id] ?? 0);
                  const name = paper.rows[i]?.title ?? '';
                  return (
                    left > 0 && (
                      <Field key={line.id} label={t('credit.line', { name, left, unit: aed(line.unitMinor) })}>
                        {(control) => (
                          <Input
                            {...control}
                            inputMode="numeric"
                            aria-label={t('credit.quantityOf', { name })}
                            value={credit.quantities[line.id] ?? ''}
                            onChange={(e) => credit.onQuantityChange(line.id, e.target.value)}
                          />
                        )}
                      </Field>
                    )
                  );
                })}
              <Button variant="secondary" disabled={credit.previewing} onClick={credit.onPreview}>
                {t(credit.previewing ? 'credit.previewing' : 'credit.preview')}
              </Button>
              <p aria-live="polite" className="font-bold">
                {credit.preview &&
                  t('credit.result', {
                    total: aed(credit.preview.totalMinor),
                    subtotal: aed(credit.preview.subtotalMinor),
                    vat: aed(credit.preview.vatMinor),
                  })}
                {credit.preview && emailsOn && ` ${t('credit.emailed', who)}`}
              </p>
            </div>
            {emailOff}
            {refused}
          </ReasonedChange>
        )}
      </div>
      <SuccessBanner>{said}</SuccessBanner>
      {undo.offered && (
        <Button variant="secondary" className="self-start" disabled={undo.pending} onClick={undo.onUndo}>
          {t(undo.pending ? 'undo.pending' : 'undo.open')}
        </Button>
      )}
      {!view.open && <InvoiceRefusalText refusal={refusal} />}
    </div>
  );
}
