import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card, PageHeader } from '@credalent/ui';

export default async function NotificationsLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.messages.title')} />
      <Card loading loadingLabel={t('ops.messages.loading')} />
    </>
  );
}
