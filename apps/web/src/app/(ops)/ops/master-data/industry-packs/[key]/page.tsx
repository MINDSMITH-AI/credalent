import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { tablesModel } from '@/features/ops/domain/masterData.ts';
import { catalogueEditorView, platformOperator } from '@/server/operator';
import { MasterDataScreen } from '../../MasterDataScreen.tsx';

export async function generateMetadata({
  params,
}: PageProps<'/ops/master-data/industry-packs/[key]'>): Promise<Metadata> {
  await platformOperator('master_data.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const key = (await params).key;
  const pack = tablesModel(await catalogueEditorView()).packs.find((p) => p.key === key);
  return { title: pack?.label ?? t('ops.catalogue.lists.names.industry-packs') };
}

// One industry pack with its competencies. An unknown key is a 404.
export default async function IndustryPackPage({ params }: PageProps<'/ops/master-data/industry-packs/[key]'>) {
  await platformOperator('master_data.view');
  return <MasterDataScreen section={{ name: 'pack', key: (await params).key }} />;
}
