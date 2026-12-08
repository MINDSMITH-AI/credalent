import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card, PageHeader } from '@credalent/ui';

export default async function SettingsLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('settings.title')} />
      <Card loading loadingLabel={t('settings.loading')} className="max-w-3xl" />
    </>
  );
}
