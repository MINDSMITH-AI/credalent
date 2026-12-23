'use client';

import { AccountActions } from '@/features/ops/components/AccountActions.tsx';
import { ChangePlan } from '@/features/ops/components/ChangePlan.tsx';
import { ExtendTrial } from '@/features/ops/components/ExtendTrial.tsx';
import type { PlanOption, SubscriptionOverview } from '@/features/ops/domain/account.ts';
import { useChangePlanController, type CurrentPlan } from '@/features/ops/hooks/useChangePlanController.ts';
import { useExtendTrialController, type CurrentTrial } from '@/features/ops/hooks/useExtendTrialController.ts';

function ChangePlanFlow({ current, plans }: { current: CurrentPlan; plans: PlanOption[] }) {
  return <ChangePlan {...useChangePlanController(current, plans)} />;
}

function ExtendTrialFlow({ trial }: { trial: CurrentTrial }) {
  return <ExtendTrial {...useExtendTrialController(trial)} />;
}

/** One workspace's account actions (AIV-P5-057): only those that apply to it are offered. */
export function AccountActionsClient({
  workspaceId,
  subscription,
  plans,
  trial,
}: {
  workspaceId: string;
  subscription: SubscriptionOverview | null;
  plans: PlanOption[];
  trial: CurrentTrial | null;
}) {
  return (
    <AccountActions subscription={subscription} trialEndsOn={trial?.endsOn ?? null}>
      {subscription && <ChangePlanFlow current={{ ...subscription, workspaceId }} plans={plans} />}
      {trial && <ExtendTrialFlow trial={trial} />}
    </AccountActions>
  );
}
