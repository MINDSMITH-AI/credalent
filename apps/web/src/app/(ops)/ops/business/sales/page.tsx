import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { onlyReal } from '@/features/ops-business/domain/book.ts';
import { salesView } from '@/features/ops-business/domain/sales.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';
import { SalesClient } from './SalesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.sales') };
}

export default async function SalesPage() {
  await platformOperator('business.view');
  notInPilot();
  const book = onlyReal(await businessBook());
  return <SalesClient view={salesView(book)} />;
}
