import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getFinanceSettings, platformOperator } from '@/server/operator';
import { BillingFormClient } from './BillingFormClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.invoices.settings.title') };
}

// Finance settings (AIV-P5-046): what every invoice prints as From and Pay by bank transfer. Not found in the pilot.
export default async function FinanceSettingsPage() {
  await platformOperator('subscription.change');
  const [stored, t] = await Promise.all([getFinanceSettings(), getTranslations(defaultLocale, defaultTimeZone)]);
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
              t('ops.invoices.settings.title'),
            ]}
          />
        }
        title={t('ops.invoices.settings.title')}
      />
      <BillingFormClient form={{ kind: 'settings', stored }} cancelHref="/ops/billing/invoices" />
    </>
  );
}
