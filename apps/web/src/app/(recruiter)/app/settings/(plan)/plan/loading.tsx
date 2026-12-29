import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card } from '@credalent/ui';
import { PlanUsageHeader } from './PlanUsageClient.tsx';

export default async function PlanLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PlanUsageHeader />
      <Card loading loadingLabel={t('planUsage.loading')} />
    </>
  );
}
