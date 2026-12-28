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
export default async function NewInvoicePage() {
  await platformOperator('subscription.change');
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
      <StartInvoiceClient customers={customers.toSorted((a, b) => a.name.localeCompare(b.name))} />
    </>
  );
}
