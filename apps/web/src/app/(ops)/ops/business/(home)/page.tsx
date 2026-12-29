import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { operatorMay } from '@credalent/ops';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { onlyReal } from '@/features/ops-business/domain/book.ts';
import { businessHomeView } from '@/features/ops-business/domain/businessHome.ts';
import { businessBook, platformOperator } from '@/server/operator';
import { BusinessHomeClient } from './BusinessHomeClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.home') };
}

export default async function BusinessHomePage() {
  const { role } = await platformOperator('business.view');
  // The section's first page holds sales, so the pilot opens on its own page instead (#703).
  if ((await businessBook()).pilot) redirect('/ops/business/pilot');
  const book = onlyReal(await businessBook());
  return <BusinessHomeClient view={businessHomeView(book)} canOpen={operatorMay(role, 'workspaces.view')} />;
}
