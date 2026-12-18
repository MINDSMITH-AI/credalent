import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';

// Shown inside the layout, which has already checked the policy; it holds no workspace data.
export default async function WorkspaceLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.workspaces.title')} />
      <output className="block text-body text-text-2">{t('ops.workspaces.detailLoading')}</output>
    </>
  );
}
