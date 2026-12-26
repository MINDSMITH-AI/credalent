import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { urlSearch } from '@/features/ops/domain/workspaces.ts';
import { searchWorkspaces } from '@/features/ops/services/searchWorkspaces.ts';
import { PageHeader } from '@credalent/ui';
import { platformOperator } from '@/server/operator';
import { WorkspacesClient } from './WorkspacesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('workspaces.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.workspaces.title') };
}

// The workspaces list (AIV-P2-036, ADR-012). Loading and error states: loading.tsx and error.tsx beside this page,
// inside the (list) group so the detail page keeps its own ([id]/error.tsx).
export default async function WorkspacesPage({ searchParams }: PageProps<'/ops/workspaces'>) {
  await platformOperator('workspaces.view');
  const filter = urlSearch(await searchParams);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.workspaces.title')} />
      {/* Keyed on the URL filter: a soft navigation between ?status= / ?sort= keeps the page mounted. */}
      <WorkspacesClient
        key={`${filter.status ?? ''}:${filter.sort ?? ''}`}
        initial={await searchWorkspaces({ query: '', page: 1, ...filter })}
      />
    </>
  );
}
