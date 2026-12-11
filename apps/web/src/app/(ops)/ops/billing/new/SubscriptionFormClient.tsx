'use client';

import { SubscriptionForm } from '@/features/ops/components/SubscriptionForm.tsx';
import type { Plan } from '@/features/ops/domain/subscriptions.ts';
import { useSubscriptionFormController } from '@/features/ops/hooks/useSubscriptionFormController.ts';

/** The plans and the server's UTC day as plain data from the server page: the form picks a plan and a start day. */
export function SubscriptionFormClient({ plans, today }: { plans: Plan[]; today: string }) {
  return <SubscriptionForm {...useSubscriptionFormController(plans, today)} />;
}
