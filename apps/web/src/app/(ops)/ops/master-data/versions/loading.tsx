import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card, PageHeader } from '@credalent/ui';

// Shown inside the layout, which has already checked the policy; it holds no catalogue data.
export default async function CatalogueVersionsLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.catalogue.history.title')} />
      <Card loading loadingLabel={t('ops.catalogue.history.loading')} />
    </>
  );
}
