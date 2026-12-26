import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { BusinessHome } from '@/features/ops-business/components/BusinessHome.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
import { businessHomeView } from '@/features/ops-business/domain/businessHome.ts';
import { businessBook, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.home') };
}

export default async function BusinessHomePage({ searchParams }: PageProps<'/ops/business'>) {
  await platformOperator('business.view');
  // The section's first page holds sales, so the pilot opens on its own page instead (#703).
  if ((await businessBook()).pilot) redirect('/ops/business/pilot');
  const { book, ...frame } = shownBook(await businessBook(), await searchParams);
  return (
    <BusinessFrame page="home" {...frame}>
      <BusinessHome view={businessHomeView(book)} />
    </BusinessFrame>
  );
}
