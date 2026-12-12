import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import { Pool } from '@/features/pool/components/Pool.tsx';
import { loadPool } from '@/features/pool/services/loadPool.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { screenMetadata } from '../Placeholder.tsx';

export const generateMetadata = screenMetadata('pool');

// Talent pool (AIV-P1-516): admins and recruiters only (`requireScreen`), and off until its flag is on (AIV-P1-330).
// The workspace comes from the request context, never the browser (ADR-005).
export default async function PoolPage() {
  await requireScreen('pool');
  const [people, t] = await Promise.all([loadPool(), getTranslations(defaultLocale, defaultTimeZone)]);
  if (!people) return null;
  return (
    <>
      <PageHeader title={t('shell.nav.pool')} description={t('pool.description')} />
      <Pool people={people} />
    </>
  );
}
