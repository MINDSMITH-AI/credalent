import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CompetencyFormClient } from '../../../../RecordFormClients.tsx';
import { masterDataHref, packHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.editor.addCompetency') };
}

// Add a competency to an industry kit. An unknown or archived kit is a 404.
export default async function NewCompetencyPage({
  params,
}: PageProps<'/ops/master-data/industry-packs/[key]/competencies/new'>) {
  await platformOperator('master_data.edit');
  const [t, draft, { key }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    recordModel(),
    params,
  ]);
  const pack = draft.packs.find((p) => p.key === key);
  if (!pack || pack.status === 'archived') notFound();
  return (
    <RecordPage
      title={t('ops.catalogue.editor.addCompetency')}
      trail={[
        { href: masterDataHref('industry-packs'), label: t('ops.catalogue.lists.names.industry-packs') },
        { href: packHref(pack.key), label: pack.label },
      ]}
    >
      <CompetencyFormClient key={draft.version} draft={draft} packKey={pack.key} />
    </RecordPage>
  );
}
