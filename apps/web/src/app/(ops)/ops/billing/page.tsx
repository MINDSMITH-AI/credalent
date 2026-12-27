import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BillingOverview } from '@/features/ops/components/BillingOverview.tsx';
import { billingOverview } from '@/features/ops/domain/billingOverview.ts';
import { businessBook, listInvoices, platformOperator, workspaceSubscriptions } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.billing.title') };
}

// Billing (AIV-P5-053): who pays what, and which invoices need finance. Operators only, and not found in the pilot.
export default async function BillingPage() {
  await platformOperator('subscription.change');
  const [book, subscriptions, invoices] = await Promise.all([businessBook(), workspaceSubscriptions(), listInvoices()]);
  return <BillingOverview view={billingOverview(book, subscriptions, invoices)} />;
}
