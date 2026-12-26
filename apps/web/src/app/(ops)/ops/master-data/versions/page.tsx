import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CatalogueVersions } from '@/features/ops/components/CatalogueVersions.tsx';
import { MasterDataHeader } from '@/features/ops/components/MasterDataFrame.tsx';
import { historyPage, historyPageCount } from '@/features/ops/domain/catalogueHistory.ts';
import { listCatalogueVersions, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.history.title') };
}

// The catalogue version history (AIV-P2-050, ADR-013 point 13), read-only. Loading and error: loading.tsx and
// error.tsx beside this page. A malformed page number or one past the last page is a 404.
export default async function CatalogueVersionsPage({ searchParams }: PageProps<'/ops/master-data/versions'>) {
  await platformOperator('master_data.view');
  const page = historyPage((await searchParams)['page']);
  if (page === null) notFound();
  const [t, { total, rows }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    listCatalogueVersions(page),
  ]);
  const pageCount = historyPageCount(total);
  if (page > pageCount) notFound();
  return (
    <>
      <MasterDataHeader
        page="versions"
        title={t('ops.catalogue.history.title')}
        subtitle={t('ops.catalogue.list.subtitles.versions')}
      />
      <CatalogueVersions rows={rows} page={page} pageCount={pageCount} />
    </>
  );
}
