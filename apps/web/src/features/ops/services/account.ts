'use server';

// A workspace's account actions (AIV-P5-057). Operators only: server/operator.ts refuses anyone else with a 403, and
// answers not found while the pilot runs. The browser sends the choice, never an amount.
import { revalidatePath } from 'next/cache';
import {
  changeWorkspacePlan,
  endWorkspaceSubscription,
  extendWorkspaceTrial,
  platformOperator,
  previewPlanChange,
  previewSubscriptionEnd as previewEnd,
} from '@/server/operator';
import {
  confirmEndSubscriptionSchema,
  confirmPlanChangeSchema,
  endSubscriptionSchema,
  extendTrialSchema,
  planChangeSchema,
  SubscriptionError,
  type ConfirmEndSubscriptionRequest,
  type ConfirmPlanChangeRequest,
  type EndSubscriptionPreview,
  type EndSubscriptionRequest,
  type ExtendTrialRequest,
  type PlanChangePreview,
  type PlanChangeRequest,
  type PlanResult,
} from '../domain/account.ts';
import { workspaceHref } from '../domain/workspaces.ts';

/** An expected refusal comes back as its code; anything else is a failure the dialog names. */
const answered = async <T>(work: () => Promise<T>): Promise<PlanResult<T>> => {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof SubscriptionError) return { ok: false, error: error.code, seats: error.seatsInUse };
    throw error;
  }
};

export async function previewWorkspacePlanChange(input: PlanChangeRequest): Promise<PlanResult<PlanChangePreview>> {
  await platformOperator('subscription.change');
  const fields = planChangeSchema.parse(input);
  return answered(() => previewPlanChange(fields));
}

export async function confirmWorkspacePlanChange(input: ConfirmPlanChangeRequest): Promise<PlanResult<void>> {
  await platformOperator('subscription.change');
  const { requestKey, basedOn, effectiveOn, reason, ...fields } = confirmPlanChangeSchema.parse(input);
  const result = await answered(() => changeWorkspacePlan({ requestKey, basedOn, effectiveOn, reason, fields }));
  if (result.ok) revalidatePath(workspaceHref(fields.workspaceId));
  return result;
}

/** What ending the subscription on that day would do (AIV-P5-079). Writes nothing. */
export async function previewSubscriptionEnd(
  input: EndSubscriptionRequest,
): Promise<PlanResult<EndSubscriptionPreview>> {
  await platformOperator('subscription.change');
  const fields = endSubscriptionSchema.parse(input);
  return answered(() => previewEnd(fields));
}

export async function confirmSubscriptionEnd(input: ConfirmEndSubscriptionRequest): Promise<PlanResult<void>> {
  await platformOperator('subscription.change');
  const { reason, ...fields } = confirmEndSubscriptionSchema.parse(input);
  const result = await answered(() => endWorkspaceSubscription({ reason, fields }));
  if (result.ok) revalidatePath(workspaceHref(fields.workspaceId));
  return result;
}

export async function extendTrialOfWorkspace(input: ExtendTrialRequest): Promise<void> {
  await platformOperator('trial.extend');
  const change = extendTrialSchema.parse(input);
  await extendWorkspaceTrial(change);
  revalidatePath(workspaceHref(change.workspaceId));
}
