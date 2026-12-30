import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { startInvoiceSchema } from '@/features/ops/domain/invoices.ts';
import { companyTabHref } from '@/features/ops/domain/workspaces.ts';
import { getBillingDetails, platformOperator } from '@/server/operator';
import { BillingFormClient } from '../../settings/BillingFormClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.invoices.details.title') };
}

// One customer's billing details (AIV-P5-046): what its invoices print as Bill to, and who they are emailed to.
export default async function BillingDetailsPage({ params }: PageProps<'/ops/billing/details/[workspaceId]'>) {
  await platformOperator('subscription.change');
  const ref = startInvoiceSchema.safeParse(await params);
  const found = ref.success ? await getBillingDetails(ref.data.workspaceId) : null;
  if (!ref.success || !found) notFound();
  const { workspaceId } = ref.data;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('ops.invoices.page.breadcrumb')}
            items={[
              <Link key="1" href={companyTabHref(workspaceId, 'subscription') as Route}>
                {found.customer}
              </Link>,
              t('ops.invoices.details.title'),
            ]}
          />
        }
        title={t('ops.invoices.details.title')}
        description={found.customer}
      />
      <BillingFormClient
        form={{ kind: 'details', workspaceId, stored: found.details, countries: found.countries }}
        cancelHref={companyTabHref(workspaceId, 'subscription')}
      />
    </>
  );
}
