import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { z } from 'zod';
import {
  getWorkspaceFacts,
  getWorkspaceSubscription,
  listFeatureMaster,
  listPlans,
  platformOperator,
} from '@/server/operator';
import { SubscriptionFormClient } from './SubscriptionFormClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('subscription.change');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.subscriptions.title') };
}

// The workspace named by `?workspace=` (an opaque id), if a subscription can be started for it; otherwise the operator
// searches, as from the Billing page.
async function chosenWorkspace(raw: unknown) {
  const id = z.uuid().safeParse(raw);
  if (!id.success) return null;
  const [facts, account] = await Promise.all([getWorkspaceFacts(id.data), getWorkspaceSubscription(id.data)]);
  return facts && account && !account.subscription ? { id: facts.id, name: facts.name } : null;
}

// Create a subscription (AIV-P5-028): operators only; the /ops/billing layout makes it not found while the pilot runs. The
// form lists the plans on sale; the first invoice is computed by the server (previewSubscription), and creating is the
// createSubscription server action, which checks the policy and makes the amount again from the plan.
export default async function NewSubscriptionPage({ searchParams }: PageProps<'/ops/billing/new'>) {
  await platformOperator('subscription.change');
  // shortcut: the server's clock via `new Date()`, as the other console pages; use the Clock port when the app has one.
  const [plans, features, workspace] = await Promise.all([
    listPlans(),
    listFeatureMaster(),
    searchParams.then((params) => chosenWorkspace(params.workspace)),
  ]);
  return (
    <SubscriptionFormClient
      plans={plans}
      features={features}
      today={new Date().toISOString().slice(0, 10)}
      workspace={workspace}
    />
  );
}
