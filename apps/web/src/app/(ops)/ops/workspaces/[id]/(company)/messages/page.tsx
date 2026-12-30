import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { companyTabHref } from '@/features/ops/domain/workspaces.ts';
import { listMessages, platformOperator } from '@/server/operator';
import { messagesQuery, messagesView } from '../../../../notifications/messagesView.ts';
import { openCompany } from '../openCompany.ts';
import { CompanyMessagesClient } from './CompanyMessagesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('news.write');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.workspaces.tabs.messages') };
}

// The messages a company was sent: by name, to everyone, or about a known problem that reached it (AIV-P2-245).
export default async function CompanyMessagesPage({
  params,
  searchParams,
}: PageProps<'/ops/workspaces/[id]/messages'>) {
  await platformOperator('news.write');
  const { workspace } = await openCompany(params);
  const query = messagesQuery.parse(await searchParams);
  const found = await listMessages({ ...query, workspaceId: workspace.id });
  return (
    <CompanyMessagesClient
      view={messagesView(query, found)}
      workspaceId={workspace.id}
      base={companyTabHref(workspace.id, 'messages')}
    />
  );
}
