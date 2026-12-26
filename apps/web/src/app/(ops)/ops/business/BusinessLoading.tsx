import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card, PageHeader } from '@credalent/ui';

// Each page has its own loading.tsx with this, below that page's layout: one for the whole section would sit above the
// layouts' checks and send a refusal as a 200 (access.spec.ts). It holds no workspace data.
export default async function BusinessLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.business.title')} />
      <Card loading loadingLabel={t('ops.business.loading')} />
    </>
  );
}
