import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { platformOperator } from '@/server/operator';
import { MasterDataScreen } from '../MasterDataScreen.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.lists.names.industry-packs') };
}

export default async function IndustryPacksPage() {
  await platformOperator();
  return <MasterDataScreen section={{ name: 'industry-packs' }} />;
}
