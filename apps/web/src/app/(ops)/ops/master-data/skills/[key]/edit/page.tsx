import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SkillFormClient } from '../../../RecordFormClients.tsx';
import { masterDataHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.skills.edit') };
}

// Edit a skill and its aliases; its links to competencies are managed on the competency. An unknown key is a 404.
export default async function EditSkillPage({ params }: PageProps<'/ops/master-data/skills/[key]/edit'>) {
  await platformOperator('master_data.edit');
  const [t, draft, { key }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    recordModel(),
    params,
  ]);
  const row = draft.skillEntries.find((s) => s.key === key);
  if (!row) notFound();
  return (
    <RecordPage
      title={t('ops.catalogue.skills.edit')}
      trail={[{ href: masterDataHref('skills'), label: t('ops.catalogue.lists.names.skills') }]}
      record={{ name: row.name, status: row.status, version: draft.version }}
    >
      <SkillFormClient key={draft.version} draft={draft} row={row} />
    </RecordPage>
  );
}
