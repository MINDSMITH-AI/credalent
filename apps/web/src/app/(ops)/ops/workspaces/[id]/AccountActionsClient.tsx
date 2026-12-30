'use client';

import { AccountActions } from '@/features/ops/components/AccountActions.tsx';
import { ChangePlan } from '@/features/ops/components/ChangePlan.tsx';
import { EndSubscription } from '@/features/ops/components/EndSubscription.tsx';
import { ExtendTrial } from '@/features/ops/components/ExtendTrial.tsx';
import type { PlanOption, SubscriptionOverview } from '@/features/ops/domain/account.ts';
import { useChangePlanController, type CurrentPlan } from '@/features/ops/hooks/useChangePlanController.ts';
import {
  useEndSubscriptionController,
  type EndingSubscription,
} from '@/features/ops/hooks/useEndSubscriptionController.ts';
import { useExtendTrialController, type CurrentTrial } from '@/features/ops/hooks/useExtendTrialController.ts';

function ChangePlanFlow({ current, plans }: { current: CurrentPlan; plans: PlanOption[] }) {
  return <ChangePlan {...useChangePlanController(current, plans)} />;
}

function EndSubscriptionFlow({ ending }: { ending: EndingSubscription }) {
  return <EndSubscription {...useEndSubscriptionController(ending)} />;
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
  today,
}: {
  workspaceId: string;
  subscription: SubscriptionOverview | null;
  plans: PlanOption[];
  trial: CurrentTrial | null;
  /** The server's Gulf day. */
  today: string;
}) {
  // Once an end is recorded the terms no longer change (undoing an end has no ticket yet).
  const running = subscription && !subscription.endsOn ? subscription : null;
  return (
    <AccountActions workspaceId={workspaceId} subscription={subscription} trialEndsOn={trial?.endsOn ?? null}>
      {running && <ChangePlanFlow current={{ ...running, workspaceId }} plans={plans} />}
      {/* Stays mounted once ended, so its confirmation outlives the refresh that removes the action. */}
      {subscription && <EndSubscriptionFlow ending={{ workspaceId, today, ended: !running }} />}
      {trial && <ExtendTrialFlow trial={trial} />}
    </AccountActions>
  );
}
