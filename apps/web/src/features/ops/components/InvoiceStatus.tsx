'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Chip } from '@credalent/ui';
import { AlertTriangle, Check, FileMinus, FilePen, Send } from 'lucide-react';
import type { ReactNode } from 'react';
import { stateOf, type InvoiceListRow, type InvoiceState } from '../domain/invoices.ts';

const icon = 'size-3.5';
const looks: Record<InvoiceState, { tone: 'neutral' | 'info' | 'warn' | 'ok'; icon: ReactNode }> = {
  draft: { tone: 'neutral', icon: <FilePen aria-hidden="true" className={icon} /> },
  sent: { tone: 'info', icon: <Send aria-hidden="true" className={icon} /> },
  overdue: { tone: 'warn', icon: <AlertTriangle aria-hidden="true" className={icon} /> },
  paid: { tone: 'ok', icon: <Check aria-hidden="true" className={icon} /> },
  credit_note: { tone: 'neutral', icon: <FileMinus aria-hidden="true" className={icon} /> },
};

/** An invoice's status: a word with its icon, never colour alone. A credited one says so beside it. */
export function InvoiceStatus({
  invoice,
}: {
  invoice: Pick<InvoiceListRow, 'kind' | 'status' | 'overdueDays' | 'credited'>;
}) {
  const t = useTranslations('ops.invoices.status');
  const state = stateOf(invoice);
  return (
    <span className="inline-flex items-center gap-1.5">
      <Chip tone={looks[state].tone} icon={looks[state].icon}>
        {t(state, { days: invoice.overdueDays })}
      </Chip>
      {invoice.credited !== 'none' && (
        <Chip icon={<FileMinus aria-hidden="true" className={icon} />}>{t(invoice.credited)}</Chip>
      )}
    </span>
  );
}
