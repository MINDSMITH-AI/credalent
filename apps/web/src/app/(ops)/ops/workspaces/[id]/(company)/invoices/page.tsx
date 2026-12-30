import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, FormFooter } from '@credalent/ui';
import { Plus } from 'lucide-react';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { CompanyInvoices } from '@/features/ops/components/CompanyInvoices.tsx';
import { PAGE_SIZE } from '@/features/ops/domain/masterData.ts';
import { companyTabHref } from '@/features/ops/domain/workspaces.ts';
import { billingConsole, listCompanyInvoices, platformOperator } from '@/server/operator';
import { openCompany } from '../openCompany.ts';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.workspaces.tabs.invoices') };
}

// A company's invoices and credit notes (AIV-P2-245), 10 a page.
export default async function CompanyInvoicesPage({
  params,
  searchParams,
}: PageProps<'/ops/workspaces/[id]/invoices'>) {
  await platformOperator('subscription.change');
  // The layout's not found does not stop this page running: without this the pilot would log a view.
  await billingConsole('subscription.change');
  const query = await searchParams;
  const { workspace } = await openCompany(params);
  const rows = await listCompanyInvoices(workspace);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  // A page past the end, or none, is one that exists.
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(query.page)) || 1));
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <CompanyInvoices
        rows={rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
        page={page}
        pages={pages}
        total={rows.length}
        pageSize={PAGE_SIZE}
        base={companyTabHref(workspace.id, 'invoices')}
      />
      <FormFooter
        main={
          <Link
            href={`/ops/billing/invoices/new?workspace=${workspace.id}` as Route}
            className={buttonClassName('primary')}
          >
            <Plus aria-hidden="true" className="size-4" />
            {t('ops.invoices.create')}
          </Link>
        }
      />
    </>
  );
}
