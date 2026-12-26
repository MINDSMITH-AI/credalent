import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { platformOperator } from '@/server/operator';
import { MasterDataScreen } from '../MasterDataScreen.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.lists.names.competencies') };
}

export default async function CompetenciesPage() {
  await platformOperator('master_data.view');
  return <MasterDataScreen section={{ name: 'competencies' }} />;
}
