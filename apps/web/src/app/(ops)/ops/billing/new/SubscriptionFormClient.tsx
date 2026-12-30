'use client';

import { SubscriptionForm } from '@/features/ops/components/SubscriptionForm.tsx';
import type { Feature, Plan } from '@/features/ops/domain/subscriptions.ts';
import { useSubscriptionFormController } from '@/features/ops/hooks/useSubscriptionFormController.ts';

/** The plans, the feature master and the server's Gulf day as plain data from the server page. */
export function SubscriptionFormClient({
  plans,
  today,
  features,
  workspace = null,
}: {
  plans: Plan[];
  today: string;
  features: Feature[];
  /** Chosen already, when the operator came from a workspace's page. */
  workspace?: { id: string; name: string } | null;
}) {
  return <SubscriptionForm {...useSubscriptionFormController(plans, today, features, workspace)} />;
}
