import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { queueParamsSchema } from '@/features/ops/domain/support.ts';
import { companyTabHref } from '@/features/ops/domain/workspaces.ts';
import { platformOperator, supportQueue } from '@/server/operator';
import { openCompany } from '../openCompany.ts';
import { CompanySupportClient } from './CompanySupportClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('support.answer');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.workspaces.tabs.support') };
}

// A company's requests, open and solved (AIV-P2-245). A candidate's question belongs to no company, so none is here.
export default async function CompanySupportPage({ params, searchParams }: PageProps<'/ops/workspaces/[id]/support'>) {
  await platformOperator('support.answer');
  const query = await searchParams;
  const { workspace } = await openCompany(params, query);
  const queue = await supportQueue({ ...queueParamsSchema.parse(query), workspaceId: workspace.id });
  return (
    <CompanySupportClient queue={queue} workspaceId={workspace.id} base={companyTabHref(workspace.id, 'support')} />
  );
}
