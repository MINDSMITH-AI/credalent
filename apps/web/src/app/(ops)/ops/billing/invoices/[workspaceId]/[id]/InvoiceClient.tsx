'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card, Note } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { InvoiceActions } from '@/features/ops/components/InvoiceActions.tsx';
import { InvoiceEditor } from '@/features/ops/components/InvoiceEditor.tsx';
import { InvoicePaperView } from '@/features/ops/components/InvoicePaperView.tsx';
import { invoicePaper } from '@/features/ops/domain/invoicePaper.ts';
import { aed, atNoon, invoiceHref, type InvoiceDocument } from '@/features/ops/domain/invoices.ts';
import type { InvoiceAction } from '@/features/ops/domain/invoiceViews.ts';
import { useInvoiceActionsController } from '@/features/ops/hooks/useInvoiceActionsController.ts';
import { useInvoiceEditorController } from '@/features/ops/hooks/useInvoiceEditorController.ts';

/** One invoice or credit note: what finance can do with it on the left, and the A4 page it prints on the right. */
export function InvoiceClient({
  invoice,
  first,
  undoSeconds,
  today,
  emailsOn,
  details,
}: {
  invoice: InvoiceDocument;
  /** The dialog a list's row action asked for. */
  first: InvoiceAction | null;
  undoSeconds: number;
  /** The server's Gulf day. */
  today: string;
  emailsOn: boolean;
  /** The customer's billing details card, from the server. */
  details: ReactNode;
}) {
  const t = useTranslations('ops.invoices.page');
  const all = useTranslations();
  const format = useFormatter();
  const editor = useInvoiceEditorController(invoice, today);
  const actions = useInvoiceActionsController(invoice, { first, undoSeconds, today });
  const draft = invoice.status === 'draft';
  const paper = invoicePaper(draft ? editor.document : invoice, all);
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <InvoiceActions invoice={invoice} view={actions} emailsOn={emailsOn} dirty={draft && editor.dirty} />
        {details}
        {draft ? (
          <>
            {!invoice.seller && (
              <Note>
                {t('noSettings')}{' '}
                <Link href="/ops/billing/settings" className="font-bold underline">
                  {all('ops.invoices.settingsLink')}
                </Link>
              </Note>
            )}
            <InvoiceEditor invoice={invoice} paper={paper} view={editor} />
          </>
        ) : (
          <>
            {invoice.kind === 'invoice' && <Note>{t('readOnly')}</Note>}
            {(invoice.paidOn || invoice.remindedOn) && (
              <Card title={t('payment')} level={2}>
                <dl className="flex flex-col divide-y divide-border">
                  {[
                    [t('paidOn'), invoice.paidOn && format.dateTime(atNoon(invoice.paidOn), 'fullDate')],
                    [t('reference'), invoice.paidReference],
                    [t('remindedOn'), invoice.remindedOn && format.dateTime(atNoon(invoice.remindedOn), 'fullDate')],
                  ].map(
                    ([term, value]) =>
                      value && (
                        <div key={term} className="flex min-h-11 items-center justify-between gap-4 py-2">
                          <dt className="text-meta text-text-2">{term}</dt>
                          <dd className="text-end text-body">{value}</dd>
                        </div>
                      ),
                  )}
                </dl>
              </Card>
            )}
            {invoice.notes.length > 0 && (
              <Card title={t('notes')} level={2}>
                <ul className="flex flex-col gap-1">
                  {invoice.notes.map((note) => (
                    <li key={note.id}>
                      <Link
                        href={invoiceHref({ workspaceId: invoice.workspaceId, id: note.id }) as Route}
                        className="font-bold underline"
                      >
                        {t('note', {
                          number: note.number,
                          total: aed(note.totalMinor),
                        })}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        )}
      </div>
      <InvoicePaperView paper={paper} brand={all('emails.layout.brand')} label={t('preview')} />
    </div>
  );
}
