import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { PackFormClient } from '../../RecordFormClients.tsx';
import { masterDataHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.editor.addPack') };
}

export default async function NewPackPage() {
  await platformOperator('master_data.edit');
  const [t, draft] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), recordModel()]);
  return (
    <RecordPage
      title={t('ops.catalogue.editor.addPack')}
      trail={[{ href: masterDataHref('industry-packs'), label: t('ops.catalogue.lists.names.industry-packs') }]}
    >
      <PackFormClient key={draft.version} draft={draft} />
    </RecordPage>
  );
}
