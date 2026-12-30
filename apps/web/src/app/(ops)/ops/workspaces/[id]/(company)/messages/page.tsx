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

// A company's messages (AIV-P2-245): those naming it, every one to all companies (also one sent before the company
// existed, and planned ones), and a known problem's once it has been delivered to the company.
export default async function CompanyMessagesPage({
  params,
  searchParams,
}: PageProps<'/ops/workspaces/[id]/messages'>) {
  await platformOperator('news.write');
  const asked = await searchParams;
  const { workspace } = await openCompany(params, asked);
  const query = messagesQuery.parse(asked);
  const found = await listMessages({ ...query, workspaceId: workspace.id });
  return (
    <CompanyMessagesClient
      view={messagesView(query, found)}
      workspaceId={workspace.id}
      base={companyTabHref(workspace.id, 'messages')}
    />
  );
}
