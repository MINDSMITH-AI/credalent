import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BillingDetailsCard } from '@/features/ops/components/BillingDetailsCard.tsx';
import { InvoiceStatus } from '@/features/ops/components/InvoiceStatus.tsx';
import { invoiceRefSchema } from '@/features/ops/domain/invoices.ts';
import { billingToday, getBillingDetails, getInvoice, invoiceEmailsOn, platformOperator } from '@/server/operator';
import { InvoiceClient } from './InvoiceClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.invoices.title') };
}

const ACTIONS = ['send', 'remind'] as const;

// One invoice or credit note (AIV-P5-049 to 051, 069): a draft is edited here, an issued one is read. Opaque ids only.
export default async function InvoicePage({
  params,
  searchParams,
}: PageProps<'/ops/billing/invoices/[workspaceId]/[id]'>) {
  await platformOperator('subscription.change');
  const ref = invoiceRefSchema.safeParse(await params);
  const [invoice, customer] = ref.success
    ? await Promise.all([getInvoice(ref.data), getBillingDetails(ref.data.workspaceId)])
    : [null, null];
  if (!invoice || !customer) notFound();
  const [t, today, emailsOn] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    billingToday(),
    invoiceEmailsOn(),
  ]);
  const { do: asked } = await searchParams;
  const title = invoice.number ?? t('ops.invoices.page.draftTitle');
  // shortcut: the server's clock via `Date.now()`, as the other console pages; use the Clock port when the app has one.
  const undoSeconds = invoice.undoUntil ? Math.max(0, (invoice.undoUntil.getTime() - Date.now()) / 1000) : 0;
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
              title,
            ]}
          />
        }
        title={title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {customer.customer} <InvoiceStatus invoice={invoice} />
          </span>
        }
      />
      <InvoiceClient
        invoice={invoice}
        // Only what the invoice's state offers: the page draws no other dialog.
        first={ACTIONS.find((action) => action === asked) ?? null}
        undoSeconds={undoSeconds}
        today={today}
        emailsOn={emailsOn}
        details={
          invoice.status === 'draft' && (
            <BillingDetailsCard
              filled
              workspaceId={invoice.workspaceId}
              details={customer.details}
              vatRateBp={invoice.vatRateBp}
            />
          )
        }
      />
    </>
  );
}
