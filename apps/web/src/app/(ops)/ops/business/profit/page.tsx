import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { Profit } from '@/features/ops-business/components/Profit.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
import { profitView } from '@/features/ops-business/domain/profit.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.money');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.profit') };
}

export default async function ProfitPage({ searchParams }: PageProps<'/ops/business/profit'>) {
  await platformOperator('business.money');
  notInPilot();
  const { book, ...frame } = shownBook(await businessBook(), await searchParams);
  return (
    <BusinessFrame page="profit" {...frame}>
      <Profit view={profitView(book)} />
    </BusinessFrame>
  );
}
