import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { JobTypeFormClient } from '../../../RecordFormClients.tsx';
import { masterDataHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.editor.editJobType') };
}

// Edit a job type. An unknown key is a 404.
export default async function EditJobTypePage({ params }: PageProps<'/ops/master-data/job-types/[key]/edit'>) {
  await platformOperator('master_data.edit');
  const [t, draft, { key }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    recordModel(),
    params,
  ]);
  const row = draft.jobTypeEntries.find((j) => j.key === key);
  if (!row) notFound();
  return (
    <RecordPage
      title={t('ops.catalogue.editor.editJobType')}
      trail={[{ href: masterDataHref('job-types'), label: t('ops.catalogue.lists.names.job-types') }]}
      record={{ name: row.label, status: row.status, version: draft.version }}
    >
      <JobTypeFormClient key={draft.version} draft={draft} row={row} />
    </RecordPage>
  );
}
