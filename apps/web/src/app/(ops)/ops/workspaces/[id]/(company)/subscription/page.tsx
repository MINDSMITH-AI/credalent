import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BillingDetailsCard } from '@/features/ops/components/BillingDetailsCard.tsx';
import { sellablePlans, type Plan } from '@/features/ops/domain/subscriptions.ts';
import {
  billingConsole,
  getBillingDetails,
  getWorkspaceSubscription,
  listDeletedSubscriptions,
  platformOperator,
} from '@/server/operator';
import { DeletedSubscriptionsClient } from '../../../../billing/DeletedSubscriptionsClient.tsx';
import { openCompany } from '../openCompany.ts';
import { AccountActionsClient } from './AccountActionsClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.workspaces.tabs.subscription') };
}

/** The plans to move to, and the one the workspace has even when it is no longer on sale (AIV-P2-240). */
const planOptions = (plans: Plan[], current: { planId: string; planName: string } | null) => {
  const options = sellablePlans(plans).map(({ id, name }) => ({ id, name }));
  return !current || options.some((option) => option.id === current.planId)
    ? options
    : [...options, { id: current.planId, name: current.planName }];
};

// A company's subscription with its actions, who is billed, and what was deleted (AIV-P2-245).
export default async function CompanySubscriptionPage({ params }: PageProps<'/ops/workspaces/[id]/subscription'>) {
  await platformOperator('subscription.change');
  // The layout's not found does not stop this page running: without this the pilot would log a view.
  await billingConsole('subscription.change');
  const { workspace } = await openCompany(params);
  const [account, billing, deleted, t] = await Promise.all([
    getWorkspaceSubscription(workspace.id),
    getBillingDetails(workspace.id),
    listDeletedSubscriptions(workspace.id),
    getTranslations(defaultLocale, defaultTimeZone),
  ]);
  if (!account) notFound();
  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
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
      </div>
      <h2 className="text-section font-bold text-text">{t('ops.billing.deleted.caption')}</h2>
      <DeletedSubscriptionsClient rows={deleted} />
    </div>
  );
}
