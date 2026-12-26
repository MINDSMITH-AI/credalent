import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { needsSecondPerson } from '@credalent/ops';
import type { Metadata } from 'next';
import { EditorHeader } from '@/features/ops/components/MasterDataFrame.tsx';
import { catalogueEditorView, platformOperator } from '@/server/operator';
import { ImportClient } from './ImportClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.importExport.title') };
}

// Import and export the platform catalogue (AIV-P1-567). Operators only. Loading and error: loading.tsx and error.tsx
// of the master data pages.
export default async function CatalogueImportPage() {
  const { role } = await platformOperator('master_data.edit');
  const [t, { published }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    catalogueEditorView(),
  ]);
  return (
    <>
      <EditorHeader title={t('ops.catalogue.importExport.title')} trail={[]} />
      <ImportClient version={published.version} asks={needsSecondPerson(role, 'master_data.publish')} />
    </>
  );
}
