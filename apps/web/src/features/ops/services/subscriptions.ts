'use server';

import { SubscriptionError, type FirstInvoice } from '@credalent/billing';
import { revalidatePath } from 'next/cache';
import {
  giveComplimentaryPlus,
  platformOperator,
  previewWorkspaceSubscription,
  startWorkspaceSubscription,
} from '@/server/operator';
import {
  complimentaryRequestSchema,
  createWorkspaceRequestSchema,
  workspaceRequestSchema,
  type ComplimentaryRequest,
  type CreateWorkspaceRequest,
  type SubscriptionResult,
  type WorkspaceRequest,
} from '../domain/subscriptions.ts';

/** An expected refusal comes back as its code; anything else is a failure and throws. */
async function refusing<T>(work: () => Promise<T>): Promise<SubscriptionResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof SubscriptionError) return { ok: false, error: error.code, featureKey: error.featureKey };
    throw error;
  }
}

/**
 * The first invoice of a workspace subscription, computed on the server from the plan and the VAT rule in force on the
 * start day (AIV-P5-028). Operators only: anyone else gets a 403. Nothing is written.
 */
export async function previewSubscription(input: WorkspaceRequest): Promise<SubscriptionResult<FirstInvoice>> {
  await platformOperator('subscription.change');
  const fields = workspaceRequestSchema.parse(input);
  return refusing(() => previewWorkspaceSubscription(fields));
}

/**
 * Starts a workspace subscription after the operator previewed it. The amount is never read from the request: it is
 * made again from the plan. The operator's id is the session's, and the request key makes confirming twice create once.
 */
export async function createSubscription(input: CreateWorkspaceRequest): Promise<SubscriptionResult<{ id: string }>> {
  await platformOperator('subscription.change');
  const { requestKey, ...fields } = createWorkspaceRequestSchema.parse(input);
  const result = await refusing(() => startWorkspaceSubscription(requestKey, fields));
  if (result.ok) revalidatePath('/ops/billing');
  return result;
}

/** Plus for a candidate account, free until its end date, with the reason kept in the audit log. */
export async function grantComplimentary(input: ComplimentaryRequest): Promise<SubscriptionResult<null>> {
  await platformOperator('subscription.change');
  const fields = complimentaryRequestSchema.parse(input);
  const result = await refusing(() => giveComplimentaryPlus(fields).then(() => null));
  if (result.ok) revalidatePath('/ops/billing');
  return result;
}
