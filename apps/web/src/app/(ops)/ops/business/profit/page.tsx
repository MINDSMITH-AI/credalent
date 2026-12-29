import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { onlyReal } from '@/features/ops-business/domain/book.ts';
import { profitView } from '@/features/ops-business/domain/profit.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';
import { ProfitClient } from './ProfitClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.money');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.profit') };
}

export default async function ProfitPage() {
  await platformOperator('business.money');
  notInPilot();
  const book = onlyReal(await businessBook());
  return <ProfitClient view={profitView(book)} months={book.months} today={book.today} />;
}
