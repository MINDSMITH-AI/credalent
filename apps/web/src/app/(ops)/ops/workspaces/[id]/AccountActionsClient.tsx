'use client';

import { AccountActions } from '@/features/ops/components/AccountActions.tsx';
import { CancelEnd } from '@/features/ops/components/CancelEnd.tsx';
import { ChangePlan } from '@/features/ops/components/ChangePlan.tsx';
import { DeleteSubscription } from '@/features/ops/components/DeleteSubscription.tsx';
import { EndSubscription } from '@/features/ops/components/EndSubscription.tsx';
import { ExtendTrial } from '@/features/ops/components/ExtendTrial.tsx';
import type { PlanOption, SubscriptionOverview } from '@/features/ops/domain/account.ts';
import { useChangePlanController, type CurrentPlan } from '@/features/ops/hooks/useChangePlanController.ts';
import {
  useEndSubscriptionController,
  type EndingSubscription,
} from '@/features/ops/hooks/useEndSubscriptionController.ts';
import { useCancelEndController, useDeleteSubscriptionController } from '@/features/ops/hooks/useRemovalControllers.ts';
import { useExtendTrialController, type CurrentTrial } from '@/features/ops/hooks/useExtendTrialController.ts';

function ChangePlanFlow({ current, plans }: { current: CurrentPlan; plans: PlanOption[] }) {
  return <ChangePlan {...useChangePlanController(current, plans)} />;
}

function EndSubscriptionFlow({ ending }: { ending: EndingSubscription }) {
  return <EndSubscription {...useEndSubscriptionController(ending)} />;
}

function CancelEndFlow(props: Parameters<typeof useCancelEndController>[0]) {
  return <CancelEnd {...useCancelEndController(props)} />;
}

function DeleteSubscriptionFlow(props: Parameters<typeof useDeleteSubscriptionController>[0]) {
  return <DeleteSubscription {...useDeleteSubscriptionController(props)} />;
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
  // Once an end is recorded the terms no longer change, until it is taken back.
  const running = subscription && !subscription.endsOn ? subscription : null;
  return (
    <AccountActions workspaceId={workspaceId} subscription={subscription} trialEndsOn={trial?.endsOn ?? null}>
      {running && <ChangePlanFlow current={{ ...running, workspaceId }} plans={plans} />}
      {/* Stays mounted once ended, so its confirmation outlives the refresh that removes the action. */}
      {subscription && <EndSubscriptionFlow ending={{ workspaceId, today, ended: !running }} />}
      {/* These two stay mounted too, so their confirmations outlive the refresh. */}
      <CancelEndFlow
        workspaceId={workspaceId}
        ending={
          subscription?.endsOn && subscription.endsOn > today
            ? { planName: subscription.planName, endsOn: subscription.endsOn, renewsOn: subscription.renewsOn }
            : null
        }
      />
      <DeleteSubscriptionFlow workspaceId={workspaceId} offered={subscription !== null} />
      {trial && <ExtendTrialFlow trial={trial} />}
    </AccountActions>
  );
}
