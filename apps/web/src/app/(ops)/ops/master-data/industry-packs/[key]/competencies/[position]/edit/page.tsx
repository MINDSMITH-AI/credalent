import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CompetencyFormClient } from '../../../../../RecordFormClients.tsx';
import { masterDataHref, packHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../../../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.editor.editCompetency') };
}

// Edit a competency of an industry kit. An unknown kit or position is a 404.
export default async function EditCompetencyPage({
  params,
}: PageProps<'/ops/master-data/industry-packs/[key]/competencies/[position]/edit'>) {
  await platformOperator('master_data.edit');
  const [t, draft, { key, position }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    recordModel(),
    params,
  ]);
  const pack = draft.packs.find((p) => p.key === key);
  const row = pack?.competencies.find((c) => String(c.position) === position);
  if (!pack || !row) notFound();
  return (
    <RecordPage
      title={t('ops.catalogue.editor.editCompetency')}
      trail={[
        { href: masterDataHref('industry-packs'), label: t('ops.catalogue.lists.names.industry-packs') },
        { href: packHref(pack.key), label: pack.label },
      ]}
      record={{ name: row.name, status: row.status, version: draft.version }}
    >
      <CompetencyFormClient key={draft.version} draft={draft} packKey={pack.key} row={row} />
    </RecordPage>
  );
}
