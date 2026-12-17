import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SkillFormClient } from '../../../RecordFormClients.tsx';
import { masterDataHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.skills.edit') };
}

// Edit a skill, with its aliases and its links to competencies. An unknown key is a 404.
export default async function EditSkillPage({ params }: PageProps<'/ops/master-data/skills/[key]/edit'>) {
  await platformOperator();
  const [t, draft, { key }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    recordModel(),
    params,
  ]);
  const row = draft.skillEntries.find((s) => s.key === key);
  if (!row) notFound();
  return (
    <RecordPage
      title={t('ops.catalogue.editor.editNamed', { name: row.name })}
      back={[{ href: masterDataHref('skills'), label: t('ops.catalogue.lists.names.skills') }]}
      // Usage is not yet available: no job names a skill until AIV-P1-560.
      record={{ status: row.status, version: draft.version, used: null }}
    >
      <SkillFormClient key={draft.version} draft={draft} row={row} />
    </RecordPage>
  );
}
