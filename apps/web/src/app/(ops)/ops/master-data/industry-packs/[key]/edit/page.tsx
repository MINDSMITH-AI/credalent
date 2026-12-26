import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PackFormClient } from '../../../RecordFormClients.tsx';
import { masterDataHref } from '@/features/ops/domain/masterData.ts';
import { platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.editor.editPack') };
}

// Edit an industry kit's label. An unknown key is a 404.
export default async function EditPackPage({ params }: PageProps<'/ops/master-data/industry-packs/[key]/edit'>) {
  await platformOperator('master_data.edit');
  const [t, draft, { key }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    recordModel(),
    params,
  ]);
  const row = draft.packs.find((p) => p.key === key);
  if (!row) notFound();
  return (
    <RecordPage
      title={t('ops.catalogue.editor.editPack')}
      trail={[{ href: masterDataHref('industry-packs'), label: t('ops.catalogue.lists.names.industry-packs') }]}
      record={{ name: row.label, status: row.status, version: draft.version }}
    >
      <PackFormClient key={draft.version} draft={draft} row={row} />
    </RecordPage>
  );
}
