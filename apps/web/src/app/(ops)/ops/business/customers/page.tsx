import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { Customers } from '@/features/ops-business/components/Customers.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
import { customersView } from '@/features/ops-business/domain/customers.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.customers') };
}

export default async function CustomersPage({ searchParams }: PageProps<'/ops/business/customers'>) {
  await platformOperator('business.view');
  notInPilot();
  const { book, ...frame } = shownBook(await businessBook(), await searchParams);
  return (
    <BusinessFrame page="customers" {...frame}>
      <Customers view={customersView(book)} />
    </BusinessFrame>
  );
}
