import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card } from '@credalent/ui';

export default async function MessageLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return <Card loading loadingLabel={t('messageCandidates.loading')} />;
}
