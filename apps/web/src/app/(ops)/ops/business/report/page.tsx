import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { Report } from '@/features/ops-business/components/Report.tsx';
import { onlyReal } from '@/features/ops-business/domain/book.ts';
import { reportView } from '@/features/ops-business/domain/report.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.report') };
}

export default async function ReportPage({ searchParams }: PageProps<'/ops/business/report'>) {
  await platformOperator('business.view');
  notInPilot();
  const params = await searchParams;
  const book = onlyReal(await businessBook());
  return <Report view={reportView(book, params)} />;
}
