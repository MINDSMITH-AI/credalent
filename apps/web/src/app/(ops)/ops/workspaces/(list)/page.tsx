import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { urlSearch } from '@/features/ops/domain/workspaces.ts';
import { searchWorkspaces } from '@/features/ops/services/searchWorkspaces.ts';
import { PageHeader } from '@credalent/ui';
import { operatorMay } from '@credalent/ops';
import { countOnTrial, platformOperator } from '@/server/operator';
import { NewWorkspaceClient } from './NewWorkspaceClient.tsx';
import { WorkspacesClient } from './WorkspacesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('workspaces.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.workspaces.title') };
}

// The workspaces list (AIV-P2-036, ADR-012). Loading and error states: loading.tsx and error.tsx beside this page,
// inside the (list) group so the detail page keeps its own ([id]/error.tsx).
export default async function WorkspacesPage({ searchParams }: PageProps<'/ops/workspaces'>) {
  const { role } = await platformOperator('workspaces.view');
  const filter = urlSearch(await searchParams);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const initial = await searchWorkspaces({ query: '', page: 1, ...filter });
  const onTrial = await countOnTrial();
  const header = {
    title: t('ops.workspaces.title'),
    description: [onTrial !== null && t('ops.workspaces.onTrial', { count: onTrial }), t('ops.workspaces.intro')]
      .filter(Boolean)
      .join(' '),
  };
  return (
    <>
      {operatorMay(role, 'workspaces.set_up') ? <NewWorkspaceClient header={header} /> : <PageHeader {...header} />}
      {/* Keyed on the URL filter, as a soft navigation between ?status= / ?sort= keeps the page mounted, and on the
          total, so a workspace just created shows at once. */}
      <WorkspacesClient key={`${filter.status ?? ''}:${filter.sort ?? ''}:${initial.total}`} initial={initial} />
    </>
  );
}
