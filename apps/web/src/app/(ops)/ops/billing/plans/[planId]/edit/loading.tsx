import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card, PageHeader } from '@credalent/ui';

// Shown inside the layout, which has already checked the policy; it holds no workspace data.
export default async function EditPlanLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.plans.edit.pageTitle')} />
      <Card loading loadingLabel={t('ops.plans.new.loading')} />
    </>
  );
}
