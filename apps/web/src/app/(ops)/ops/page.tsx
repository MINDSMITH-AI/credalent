import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { OpsDashboard } from '@/features/ops/components/OpsDashboard.tsx';
import { dashboardView } from '@/features/ops/domain/dashboard.ts';
import { operatorMay } from '@credalent/ops';
import { PageHeader } from '@credalent/ui';
import { dashboardReads, platformOperator, waitingRequests } from '@/server/operator';
import { SecondPersonClient } from './SecondPersonClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('console.open');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: { absolute: t('ops.title') } };
}

// The console home (AIV-P2-051): platform counts with links to act, and the requests waiting for a second person
// (AIV-P2-200). Each tile, and that list, handles its own failed read.
export default async function OpsHomePage() {
  const { role } = await platformOperator('console.open');
  const [t, reads, requests] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    dashboardReads(),
    waitingRequests(),
  ]);
  return (
    <>
      <PageHeader title={t('ops.nav.overview')} />
      <OpsDashboard {...dashboardView(reads, new Date())} mayApprove={operatorMay(role, 'workspaces.approve')} />
      <SecondPersonClient requests={requests} />
    </>
  );
}
