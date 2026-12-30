import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card } from '@credalent/ui';

// A tab's loading state, under the company's heading and tabs and below the tab's own permission check; no data.
export default async function TabLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return <Card loading loadingLabel={t('ops.workspaces.detailLoading')} />;
}
