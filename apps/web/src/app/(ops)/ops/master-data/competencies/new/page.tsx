import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { PlatformCompetencyFormClient } from '../../RecordFormClients.tsx';
import { masterDataHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.editor.addCompetency') };
}

// Add a platform competency (AIV-P1-683).
export default async function NewPlatformCompetencyPage() {
  await platformOperator('master_data.edit');
  const [t, draft] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), recordModel()]);
  return (
    <RecordPage
      title={t('ops.catalogue.editor.addCompetency')}
      trail={[{ href: masterDataHref('competencies'), label: t('ops.catalogue.lists.names.competencies') }]}
    >
      <PlatformCompetencyFormClient key={draft.version} draft={draft} />
    </RecordPage>
  );
}
