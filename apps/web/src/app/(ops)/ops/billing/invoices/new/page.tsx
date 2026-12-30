import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { invoiceCustomers, platformOperator } from '@/server/operator';
import { StartInvoiceClient } from './StartInvoiceClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.invoices.start.title') };
}

// Create an invoice (AIV-P5-049): pick the customer; its draft then opens. Operators only, not found in the pilot.
// `workspace` is the company chosen already, from its page (AIV-P2-245): an opaque id, used only if it is a customer's.
export default async function NewInvoicePage({ searchParams }: PageProps<'/ops/billing/invoices/new'>) {
  await platformOperator('subscription.change');
  const { workspace } = await searchParams;
  const [customers, t] = await Promise.all([invoiceCustomers(), getTranslations(defaultLocale, defaultTimeZone)]);
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('ops.invoices.page.breadcrumb')}
            items={[
              <Link key="1" href="/ops/billing/invoices">
                {t('ops.invoices.title')}
              </Link>,
              t('ops.invoices.start.title'),
            ]}
          />
        }
        title={t('ops.invoices.start.title')}
      />
      <StartInvoiceClient
        customers={customers.toSorted((a, b) => a.name.localeCompare(b.name))}
        chosen={customers.find(({ id }) => id === workspace)?.id ?? ''}
      />
    </>
  );
}
