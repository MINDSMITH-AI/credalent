import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
import { profitView } from '@/features/ops-business/domain/profit.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';
import { ProfitClient } from './ProfitClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.money');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.profit') };
}

export default async function ProfitPage({ searchParams }: PageProps<'/ops/business/profit'>) {
  await platformOperator('business.money');
  notInPilot();
  // The form reads every stored month, also with the example rows left out, so it never starts empty over one.
  const all = await businessBook();
  const { book, ...frame } = shownBook(all, await searchParams);
  return (
    <BusinessFrame page="profit" {...frame}>
      <ProfitClient view={profitView(book)} months={all.months} today={all.today} />
    </BusinessFrame>
  );
}
