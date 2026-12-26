import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card, Empty } from '@credalent/ui';

export default async function HelpLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <Card flush>
      <Empty loading title={t('help.loading')} />
    </Card>
  );
}
