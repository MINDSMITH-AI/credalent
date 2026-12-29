import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card } from '@credalent/ui';

// Each page has its own loading.tsx with this, below that page's layout: one for the whole section would sit above the
// layouts' checks and send a refusal as a 200 (access.spec.ts). The section's layout keeps the heading and tabs above it.
export default async function BusinessLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return <Card loading loadingLabel={t('ops.business.loading')} />;
}
