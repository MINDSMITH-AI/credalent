'use client';

import { SubscriptionForm } from '@/features/ops/components/SubscriptionForm.tsx';
import type { Feature, Plan } from '@/features/ops/domain/subscriptions.ts';
import { useSubscriptionFormController } from '@/features/ops/hooks/useSubscriptionFormController.ts';

/** The plans, the feature master and the server's UTC day as plain data from the server page. */
export function SubscriptionFormClient({
  plans,
  today,
  features,
}: {
  plans: Plan[];
  today: string;
  features: Feature[];
}) {
  return <SubscriptionForm {...useSubscriptionFormController(plans, today, features)} />;
}
