import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Catalogue } from '@/features/ops/components/Catalogue.tsx';
import { CatalogueVersionDetail } from '@/features/ops/components/CatalogueVersionDetail.tsx';
import { MasterDataBreadcrumb } from '@/features/ops/components/MasterDataFrame.tsx';
import { catalogueView } from '@/features/ops/domain/catalogue.ts';
import { versionNumber } from '@/features/ops/domain/catalogueHistory.ts';
import { PageHeader } from '@credalent/ui';
import { getCatalogueVersion, platformOperator } from '@/server/operator';

export async function generateMetadata({ params }: PageProps<'/ops/master-data/versions/[n]'>): Promise<Metadata> {
  await platformOperator('master_data.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const n = versionNumber((await params).n);
  return { title: n ? t('ops.catalogue.history.detailTitle', { version: n }) : t('ops.catalogue.history.title') };
}

// One published catalogue version, read-only, with its diff against the version before (AIV-P2-050). Anything that is
// not a published version number (a draft's included) is a 404: not-found.tsx beside this page.
export default async function CatalogueVersionPage({ params }: PageProps<'/ops/master-data/versions/[n]'>) {
  await platformOperator('master_data.view');
  const n = versionNumber((await params).n);
  const detail = n === null ? null : await getCatalogueVersion(n);
  if (!detail) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader
        breadcrumb={
          <MasterDataBreadcrumb
            trail={[
              { href: '/ops/master-data', label: t('ops.catalogue.title') },
              { href: '/ops/master-data/versions', label: t('ops.catalogue.history.title') },
            ]}
            current={t('ops.catalogue.history.detailTitle', { version: detail.summary.version })}
          />
        }
        title={t('ops.catalogue.history.detailTitle', { version: detail.summary.version })}
      />
      <CatalogueVersionDetail summary={detail.summary} changes={detail.changes}>
        <Catalogue view={catalogueView(detail.version)} />
      </CatalogueVersionDetail>
    </>
  );
}
