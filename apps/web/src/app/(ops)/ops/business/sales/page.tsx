import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { Sales } from '@/features/ops-business/components/Sales.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
import { salesView } from '@/features/ops-business/domain/sales.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.sales') };
}

export default async function SalesPage({ searchParams }: PageProps<'/ops/business/sales'>) {
  await platformOperator('business.view');
  notInPilot();
  const { book, ...frame } = shownBook(await businessBook(), await searchParams);
  return (
    <BusinessFrame page="sales" {...frame}>
      <Sales view={salesView(book)} />
    </BusinessFrame>
  );
}
