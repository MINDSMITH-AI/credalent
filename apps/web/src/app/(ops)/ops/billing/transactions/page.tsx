import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { Transactions } from '@/features/ops/components/Transactions.tsx';
import { PAGE_SIZE } from '@/features/ops/domain/masterData.ts';
import { transactionFilters } from '@/features/ops/domain/transactionFilters.ts';
import { transactionsView } from '@/features/ops/domain/transactions.ts';
import { billingToday, invoiceCustomers, listInvoices, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.transactions.title') };
}

// Transactions (AIV-P2-246): operators only, and not found while the pilot runs (listInvoices, server/operator.ts).
export default async function TransactionsPage({ searchParams }: PageProps<'/ops/billing/transactions'>) {
  await platformOperator('subscription.change');
  const { page, ...filters } = transactionFilters(await searchParams, await billingToday());
  const [all, customers] = await Promise.all([listInvoices(), invoiceCustomers()]);
  return (
    <Transactions
      filters={filters}
      companies={customers.toSorted((a, b) => a.name.localeCompare(b.name))}
      view={transactionsView(all, { ...filters, page })}
      pageSize={PAGE_SIZE}
      formKey={crypto.randomUUID()}
    />
  );
}
