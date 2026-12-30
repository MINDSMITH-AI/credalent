import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { MasterDataHeader } from '@/features/ops/components/MasterDataFrame.tsx';
import { familiesModel } from '@/features/ops/domain/families.ts';
import { masterDataHref, tablesModel } from '@/features/ops/domain/masterData.ts';
import { needsSecondPerson, operatorMay } from '@credalent/ops';
import { catalogueEditorView, catalogueUsage, platformOperator } from '@/server/operator';
import { FamiliesClient } from './FamiliesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.lists.names.families') };
}

// Job families and their job types (AIV-P1-556), on the live version, reached from Job types. Loading and error: the
// master data folder's.
export default async function FamiliesPage() {
  const { role } = await platformOperator('master_data.view');
  const [t, view, usage] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    catalogueEditorView(),
    // A failed usage read leaves the page working; the Archive dialog then says the count is not yet available.
    catalogueUsage().catch(() => undefined),
  ]);
  const jobTypes = { href: masterDataHref('job-types'), label: t('ops.catalogue.lists.names.job-types') };
  return (
    <>
      <MasterDataHeader page="families" title={t('ops.catalogue.lists.names.families')} trail={[jobTypes]} />
      <FamiliesClient
        families={familiesModel(view.published)}
        draft={tablesModel(view, usage, needsSecondPerson(role, 'master_data.publish'))}
        readOnly={!operatorMay(role, 'master_data.edit')}
      />
    </>
  );
}
