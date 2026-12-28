import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import { deletionRequestQueue, platformOperator } from '@/server/operator';
import { PrivacyClient } from './PrivacyClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('privacy.handle');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.privacy.title') };
}

// Candidates' deletion requests with their due dates (AIV-P1-404, #1219).
export default async function PrivacyPage() {
  await platformOperator('privacy.handle');
  const [t, rows] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), deletionRequestQueue()]);
  return (
    <>
      <PageHeader title={t('ops.privacy.title')} description={t('ops.privacy.lead')} />
      <PrivacyClient rows={rows} />
    </>
  );
}
