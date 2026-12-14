import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card } from '@credalent/ui';

// No heading: the page's own h1 follows, and the streamed HTML keeps this skeleton (AIV-P1-495).
export default async function CompareLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return <Card loading loadingLabel={t('compare.loading')} />;
}
