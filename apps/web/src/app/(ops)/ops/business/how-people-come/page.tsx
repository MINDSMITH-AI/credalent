import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { HowPeopleCome } from '@/features/ops-business/components/HowPeopleCome.tsx';
import { onlyReal } from '@/features/ops-business/domain/book.ts';
import { howPeopleComeView } from '@/features/ops-business/domain/howPeopleCome.ts';
import { businessBook, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.people') };
}

export default async function HowPeopleComePage() {
  await platformOperator('business.view');
  const book = onlyReal(await businessBook());
  return <HowPeopleCome view={howPeopleComeView(book)} />;
}
