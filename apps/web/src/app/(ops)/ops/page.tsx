import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { OpsDashboard } from '@/features/ops/components/OpsDashboard.tsx';
import { dashboardView } from '@/features/ops/domain/dashboard.ts';
import { operatorMay } from '@credalent/ops';
import { PageHeader } from '@credalent/ui';
import { dashboardReads, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('console.open');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: { absolute: t('ops.title') } };
}

// The console home (AIV-P2-051): platform counts with links to act. Each tile handles its own failed read.
export default async function OpsHomePage() {
  const { role } = await platformOperator('console.open');
  const [t, reads] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), dashboardReads()]);
  return (
    <>
      <PageHeader title={t('ops.nav.overview')} />
      <OpsDashboard {...dashboardView(reads, new Date())} mayApprove={operatorMay(role, 'workspaces.approve')} />
    </>
  );
}
