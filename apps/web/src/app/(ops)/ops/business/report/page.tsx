import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { Report } from '@/features/ops-business/components/Report.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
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
  const { book, ...frame } = shownBook(await businessBook(), params);
  return (
    <BusinessFrame page="report" {...frame}>
      <Report view={reportView(book, params, frame.real)} />
    </BusinessFrame>
  );
}
