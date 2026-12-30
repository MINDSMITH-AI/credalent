import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { needsSecondPerson, operatorMay } from '@credalent/ops';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { CompanyTabs } from '@/features/ops/components/CompanyTabs.tsx';
import { WorkspaceTags } from '@/features/ops/components/WorkspaceBadges.tsx';
import {
  COMPANY_TABS,
  companyTabHref,
  nextChange,
  statusChangeAction,
  type CompanyTab,
} from '@/features/ops/domain/workspaces.ts';
import { billingScreens, getWorkspaceFacts, platformOperator, statusChangeWaiting } from '@/server/operator';
import { StatusChangeClient } from '../../../StatusChangeClient.tsx';

/**
 * One page per company (AIV-P2-245, ADR-012): the heading, the status change and the tabs, kept while a tab loads. Each
 * tab is its own address with its own permission, checked again in its folder. A tab the role may not open is not
 * drawn. From AWorkspace.dc.html and A-Workspace.dc.html; deviations:
 * - No artboard draws tabs; they are the console's page tabs, as under Business.
 * - "Invoices and payments", "Support" and "Messages" are on neither workspace artboard.
 * - "Export workspace data" on AWorkspace.dc.html is not built (owner: no data export).
 * - Artboard 2.2 draws "Account actions" on the detail page: that card and the billing details are on the Subscription
 *   tab, so every price is behind that tab's permission and pilot gate (ticket's tab table).
 * - A tab's start button is in the bottom bar (DESIGN.md "Bottom bar"), not top right as the ticket's sketch draws;
 *   "Start a subscription" is a secondary button inside its card, as that card already had it.
 */
export default async function CompanyLayout({ children, params }: LayoutProps<'/ops/workspaces/[id]'>) {
  const { role } = await platformOperator('workspaces.view');
  const id = z.uuid().safeParse((await params).id);
  const workspace = id.success ? await getWorkspaceFacts(id.data) : null;
  if (!workspace) notFound();
  // Only what the role may do is offered (AIV-P2-199); the server refuses the rest whatever the page shows.
  const next = nextChange(workspace.status);
  const change = next && operatorMay(role, statusChangeAction(next)) ? next : null;
  const billing = billingScreens() && operatorMay(role, 'subscription.change');
  const shown: Record<CompanyTab, boolean> = {
    overview: true,
    people: operatorMay(role, 'company.people_view'),
    subscription: billing,
    invoices: billing,
    support: operatorMay(role, 'support.answer'),
    messages: operatorMay(role, 'news.write'),
    activity: operatorMay(role, 'audit.read'),
  };
  const [waiting, t] = await Promise.all([
    change ? statusChangeWaiting(workspace.id, change) : false,
    getTranslations(defaultLocale, defaultTimeZone),
  ]);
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
    tabs: (
      <CompanyTabs
        label={t('ops.workspaces.tabs.label')}
        tabs={COMPANY_TABS.filter((tab) => shown[tab]).map((tab) => ({
          href: companyTabHref(workspace.id, tab),
          label: t(`ops.workspaces.tabs.${tab}`),
        }))}
      />
    ),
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
      {children}
    </>
  );
}
