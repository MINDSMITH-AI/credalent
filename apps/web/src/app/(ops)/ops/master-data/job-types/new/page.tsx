import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { JobTypeFormClient } from '../../RecordFormClients.tsx';
import { masterDataHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.editor.addJobType') };
}

export default async function NewJobTypePage() {
  await platformOperator('master_data.edit');
  const [t, draft] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), recordModel()]);
  return (
    <RecordPage
      title={t('ops.catalogue.editor.addJobType')}
      trail={[{ href: masterDataHref('job-types'), label: t('ops.catalogue.lists.names.job-types') }]}
    >
      <JobTypeFormClient key={draft.version} draft={draft} />
    </RecordPage>
  );
}
