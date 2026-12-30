import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata, Route } from 'next';
import { z } from 'zod';
import { WorkspaceDetail } from '@/features/ops/components/WorkspaceDetail.tsx';
import { companyTabHref, nextChange, statusChangeAction } from '@/features/ops/domain/workspaces.ts';
import { operatorMay } from '@credalent/ops';
import {
  getFirstAdminInvitation,
  getWorkspaceFacts,
  listOperatorActions,
  platformOperator,
  supportAccessPanel,
} from '@/server/operator';
import { openCompany } from '../openCompany.ts';
import { AiBudgetClient } from './AiBudgetClient.tsx';
import { FirstAdminClient } from './FirstAdminClient.tsx';
import { SupportAccessClient } from './SupportAccessClient.tsx';

export async function generateMetadata({ params }: PageProps<'/ops/workspaces/[id]'>): Promise<Metadata> {
  await platformOperator('workspaces.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const id = z.uuid().safeParse((await params).id);
  const workspace = id.success ? await getWorkspaceFacts(id.data) : null;
  return { title: workspace?.name ?? t('ops.workspaces.title') };
}

// The Overview tab: a workspace's platform facts (AIV-P2-036, ADR-012). The heading and tabs are the layout's.
export default async function WorkspacePage({ params }: PageProps<'/ops/workspaces/[id]'>) {
  await platformOperator('workspaces.view');
  const { workspace, role } = await openCompany(params);
  const next = nextChange(workspace.status);
  const change = next && operatorMay(role, statusChangeAction(next)) ? next : null;
  const setsUp = operatorMay(role, 'workspaces.set_up');
  const [access, history, firstAdmin] = await Promise.all([
    // Only an operator whose role may ask sees it (ADR-029 point 6).
    operatorMay(role, 'workspace.look_inside') ? supportAccessPanel(workspace.id) : null,
    listOperatorActions(workspace.id),
    setsUp ? getFirstAdminInvitation(workspace.id) : null,
  ]);
  return (
    <WorkspaceDetail
      workspace={workspace}
      history={history}
      {...(operatorMay(role, 'company.people_view') && {
        peopleHref: companyTabHref(workspace.id, 'people') as Route,
      })}
    >
      {setsUp && <FirstAdminClient workspaceId={workspace.id} invitation={firstAdmin} />}
      <AiBudgetClient workspaceId={workspace.id} ai={workspace.ai} canChange={operatorMay(role, 'ai_limit.change')} />
      {/* The status change in the header is the page's one primary action when there is one. */}
      {access && <SupportAccessClient panel={access} primary={!change} />}
    </WorkspaceDetail>
  );
}
