import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { platformOperator } from '@/server/operator';
import { MasterDataScreen } from '../MasterDataScreen.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('quality.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.lists.names.evaluations') };
}

export default async function EvaluationsPage() {
  await platformOperator('quality.view');
  return <MasterDataScreen section={{ name: 'evaluations' }} />;
}
