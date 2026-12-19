import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card, PageHeader } from '@credalent/ui';

// Shown inside the layout, which has already checked the policy; it holds no workspace data.
export default async function PlansLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.plans.title')} />
      <Card loading loadingLabel={t('ops.plans.loading')} />
    </>
  );
}
