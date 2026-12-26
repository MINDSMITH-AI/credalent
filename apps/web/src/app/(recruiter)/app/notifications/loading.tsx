import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card, Empty, PageHeader } from '@credalent/ui';

export default async function NotificationsLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('shell.nav.notifications')} description={t('bell.lead')} />
      <Card flush>
        <Empty title={t('bell.loading')} loading />
      </Card>
    </>
  );
}
