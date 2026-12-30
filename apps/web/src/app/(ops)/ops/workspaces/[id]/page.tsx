import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { BillingDetailsCard } from '@/features/ops/components/BillingDetailsCard.tsx';
import { WorkspaceTags } from '@/features/ops/components/WorkspaceBadges.tsx';
import { WorkspaceDetail } from '@/features/ops/components/WorkspaceDetail.tsx';
import { sellablePlans, type Plan } from '@/features/ops/domain/subscriptions.ts';
import { nextChange, statusChangeAction } from '@/features/ops/domain/workspaces.ts';
import { needsSecondPerson, operatorMay } from '@credalent/ops';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import {
  getAudit,
  getBillingDetails,
  getFirstAdminInvitation,
  getWorkspaceFacts,
  getWorkspaceSubscription,
  listOperatorActions,
  platformOperator,
  statusChangeWaiting,
  supportAccessPanel,
} from '@/server/operator';
import { AccountActionsClient } from './AccountActionsClient.tsx';
import { AiBudgetClient } from './AiBudgetClient.tsx';
import { FirstAdminClient } from './FirstAdminClient.tsx';
import { SupportAccessClient } from './SupportAccessClient.tsx';
import { StatusChangeClient } from '../../StatusChangeClient.tsx';

/** The plans to move to, and the one the workspace has even when it is no longer on sale (AIV-P2-240). */
const planOptions = (plans: Plan[], current: { planId: string; planName: string } | null) => {
  const options = sellablePlans(plans).map(({ id, name }) => ({ id, name }));
  return !current || options.some((option) => option.id === current.planId)
    ? options
    : [...options, { id: current.planId, name: current.planName }];
};

export async function generateMetadata({ params }: PageProps<'/ops/workspaces/[id]'>): Promise<Metadata> {
  await platformOperator('workspaces.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const id = z.uuid().safeParse((await params).id);
  const workspace = id.success ? await getWorkspaceFacts(id.data) : null;
  return { title: workspace?.name ?? t('ops.workspaces.title') };
}

// A workspace's platform facts (AIV-P2-036, ADR-012). The id is opaque; anything that is not a workspace is a 404.
export default async function WorkspacePage({ params }: PageProps<'/ops/workspaces/[id]'>) {
  const { userId, role } = await platformOperator('workspaces.view');
  const id = z.uuid().safeParse((await params).id);
  const workspace = id.success ? await getWorkspaceFacts(id.data) : null;
  if (!workspace) notFound();
  // Recorded on the server before the page renders (ADR-012 point 8), so every view of a workspace is in the log.
  await getAudit().recordPlatform({
    actorId: userId,
    action: 'ops.workspace_viewed',
    subject: { type: 'workspace', id: workspace.id },
  });
  // Only what the role may do is offered (AIV-P2-199); the server refuses the rest whatever the page shows.
  const next = nextChange(workspace.status);
  const change = next && operatorMay(role, statusChangeAction(next)) ? next : null;
  const setsUp = operatorMay(role, 'workspaces.set_up');
  const [waiting, access, t, history, account, firstAdmin] = await Promise.all([
    change ? statusChangeWaiting(workspace.id, change) : false,
    // Only an operator whose role may ask sees it (ADR-029 point 6).
    operatorMay(role, 'workspace.look_inside') ? supportAccessPanel(workspace.id) : null,
    getTranslations(defaultLocale, defaultTimeZone),
    listOperatorActions(workspace.id),
    getWorkspaceSubscription(workspace.id),
    setsUp ? getFirstAdminInvitation(workspace.id) : null,
  ]);
  // Who is billed and how (AIV-P5-046): for the roles that see the account actions, never in the pilot.
  const billing = account && (await getBillingDetails(workspace.id));
  const header = {
    breadcrumb: (
      <Breadcrumb
        label={t('ops.workspaces.detail.breadcrumb')}
        items={[
          <Link key="1" href="/ops/workspaces">
            {t('ops.workspaces.title')}
          </Link>,
          workspace.name,
        ]}
      />
    ),
    title: workspace.name,
    description: <WorkspaceTags workspace={workspace} />,
  };
  return (
    <>
      {change ? (
        // The control sits in the header and what it says once confirmed under it (AIV-P2-237).
        <StatusChangeClient
          workspace={{ id: workspace.id, name: workspace.name }}
          change={change}
          asks={needsSecondPerson(role, statusChangeAction(change))}
          waiting={waiting}
          header={header}
        />
      ) : (
        <PageHeader {...header} />
      )}
      <WorkspaceDetail
        workspace={workspace}
        history={history}
        {...(operatorMay(role, 'company.people_view') && {
          peopleHref: `/ops/workspaces/${workspace.id}/people` as Route,
        })}
        accountActions={
          account && (
            <>
              <AccountActionsClient
                workspaceId={workspace.id}
                subscription={account.subscription}
                today={account.today}
                plans={planOptions(account.plans, account.subscription)}
                trial={
                  workspace.trialEndsOn
                    ? {
                        workspaceId: workspace.id,
                        name: workspace.name,
                        endsOn: workspace.trialEndsOn,
                        extendedDays: workspace.trialExtendedDays,
                        today: account.today,
                      }
                    : null
                }
              />
              {billing && <BillingDetailsCard workspaceId={workspace.id} details={billing.details} vat={billing.vat} />}
            </>
          )
        }
      >
        {setsUp && <FirstAdminClient workspaceId={workspace.id} invitation={firstAdmin} />}
        <AiBudgetClient workspaceId={workspace.id} ai={workspace.ai} canChange={operatorMay(role, 'ai_limit.change')} />
        {access && <SupportAccessClient panel={access} primary={!change} />}
      </WorkspaceDetail>
    </>
  );
}
