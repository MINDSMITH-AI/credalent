import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { HowPeopleCome } from '@/features/ops-business/components/HowPeopleCome.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
import { howPeopleComeView } from '@/features/ops-business/domain/howPeopleCome.ts';
import { businessBook, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.people') };
}

export default async function HowPeopleComePage({ searchParams }: PageProps<'/ops/business/how-people-come'>) {
  await platformOperator('business.view');
  const { book, ...frame } = shownBook(await businessBook(), await searchParams);
  return (
    <BusinessFrame page="people" {...frame}>
      <HowPeopleCome view={howPeopleComeView(book)} />
    </BusinessFrame>
  );
}
