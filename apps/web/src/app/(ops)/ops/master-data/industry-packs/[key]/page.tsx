import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { platformOperator } from '@/server/operator';
import { MasterDataScreen } from '../../MasterDataScreen.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.lists.names.industry-packs') };
}

// One industry pack with its sub-items: competencies and regional hints. An unknown key is a 404.
export default async function IndustryPackPage({ params }: PageProps<'/ops/master-data/industry-packs/[key]'>) {
  await platformOperator();
  return <MasterDataScreen section={{ name: 'pack', key: (await params).key }} />;
}
