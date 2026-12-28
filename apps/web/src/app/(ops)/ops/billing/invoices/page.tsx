import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import {
  filtered,
  filterOf,
  INVOICE_FILTERS,
  invoiceTiles,
  lastMonth,
  type InvoiceFilter,
} from '@/features/ops/domain/invoices.ts';
import { PAGE_SIZE } from '@/features/ops/domain/masterData.ts';
import { billingToday, listInvoices, platformOperator } from '@/server/operator';
import { InvoicesClient } from './InvoicesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.invoices.title') };
}

// Invoices (AIV-P5-048): operators only, and not found while the pilot runs (listInvoices, server/invoices.ts).
export default async function InvoicesPage({ searchParams }: PageProps<'/ops/billing/invoices'>) {
  await platformOperator('subscription.change');
  const { status, page: asked } = await searchParams;
  const all = await listInvoices();
  const filter = filterOf(status);
  const matching = filtered(all, filter);
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  // A page past the end, or none, is one that exists.
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(asked)) || 1));
  const today = await billingToday();
  return (
    <InvoicesClient
      rows={matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
      counts={
        Object.fromEntries(INVOICE_FILTERS.map((f) => [f, filtered(all, f).length])) as Record<InvoiceFilter, number>
      }
      tiles={invoiceTiles(all, today)}
      filter={filter}
      page={page}
      pages={pages}
      total={matching.length}
      pageSize={PAGE_SIZE}
      month={`${lastMonth(today)}-01`}
    />
  );
}
