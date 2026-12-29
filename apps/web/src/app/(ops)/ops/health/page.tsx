import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import { HealthReport } from '@/features/ops/components/HealthReport.tsx';
import { healthView } from '@/features/ops/domain/health.ts';
import { healthReads, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('events.requeue');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.health.title') };
}

// System health (AIV-P5-023, ADR-012): services, email delivery and background work from counts alone. Loading and
// error: loading.tsx and error.tsx beside this page.
export default async function HealthPage() {
  await platformOperator('events.requeue');
  const [t, reads] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), healthReads()]);
  return (
    <>
      <PageHeader title={t('ops.health.title')} description={t('ops.health.lead')} />
      <HealthReport view={healthView(reads)} />
    </>
  );
}
