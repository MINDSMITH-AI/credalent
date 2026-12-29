import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { Customers } from '@/features/ops-business/components/Customers.tsx';
import { onlyReal } from '@/features/ops-business/domain/book.ts';
import { customersView } from '@/features/ops-business/domain/customers.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.customers') };
}

export default async function CustomersPage() {
  await platformOperator('business.view');
  notInPilot();
  const book = onlyReal(await businessBook());
  return <Customers view={customersView(book)} />;
}
