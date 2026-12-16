import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import { MasterDataTabs } from '@/features/ops/components/CatalogueEditor.tsx';
import { familiesModel } from '@/features/ops/domain/families.ts';
import { tablesModel } from '@/features/ops/domain/masterData.ts';
import { catalogueEditorView, platformOperator } from '@/server/operator';
import { FamiliesClient } from './FamiliesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.lists.names.families') };
}

// Job families and their roles (AIV-P1-556), on the live version. Loading and error: the master data folder's.
export default async function FamiliesPage() {
  await platformOperator();
  const [t, view] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), catalogueEditorView()]);
  return (
    <>
      <PageHeader title={t('ops.catalogue.title')} />
      <div className="flex flex-col gap-6">
        <MasterDataTabs current="families" />
        <FamiliesClient families={familiesModel(view.published)} draft={tablesModel(view)} />
      </div>
    </>
  );
}
