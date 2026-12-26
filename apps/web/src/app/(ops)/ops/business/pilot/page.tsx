import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { Pilot } from '@/features/ops-business/components/Pilot.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
import { pilotView } from '@/features/ops-business/domain/pilot.ts';
import { businessBook, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.pilot') };
}

export default async function PilotPage({ searchParams }: PageProps<'/ops/business/pilot'>) {
  await platformOperator('business.view');
  const { book, ...frame } = shownBook(await businessBook(), await searchParams);
  return (
    <BusinessFrame page="pilot" {...frame}>
      <Pilot view={pilotView(book)} />
    </BusinessFrame>
  );
}
