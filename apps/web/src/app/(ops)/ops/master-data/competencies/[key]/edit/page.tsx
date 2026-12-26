import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PlatformCompetencyFormClient } from '../../../RecordFormClients.tsx';
import { masterDataHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.editor.editCompetency') };
}

// Edit a platform competency and its linked skills (AIV-P1-683). An unknown key is a 404.
export default async function EditPlatformCompetencyPage({
  params,
}: PageProps<'/ops/master-data/competencies/[key]/edit'>) {
  await platformOperator('master_data.edit');
  const [t, draft, { key }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    recordModel(),
    params,
  ]);
  const row = draft.competencyEntries.find((c) => c.key === key);
  if (!row) notFound();
  return (
    <RecordPage
      title={t('ops.catalogue.editor.editCompetency')}
      trail={[{ href: masterDataHref('competencies'), label: t('ops.catalogue.lists.names.competencies') }]}
      record={{ name: row.name, status: row.status, version: draft.version }}
    >
      <PlatformCompetencyFormClient key={draft.version} draft={draft} row={row} />
    </RecordPage>
  );
}
