'use server';

import { PlanError } from '@credalent/billing';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  changeDefaultPlan,
  changeDraftPlan,
  createDraftPlan,
  platformOperator,
  previewPlanDeletion,
  putPlanOnSale,
  removePlan,
  restoreDeletedPlan,
} from '@/server/operator';
import {
  createPlanSchema,
  defaultPlanSchema,
  editPlanSchema,
  planRemovalSchema,
  putOnSaleSchema,
  type CreatePlanRequest,
  type PlanRemovalRequest,
  type CreatePlanResult,
  type DefaultPlanRequest,
  type DefaultPlanResult,
  type EditPlanRequest,
  type EditPlanResult,
  type PutOnSaleRequest,
  type PutOnSaleResult,
} from '../domain/plans.ts';

const idSchema = z.uuid();

/** An expected refusal comes back as its code; anything else is a failure and throws. */
async function refusing<T>(
  work: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: PlanError['code']; featureKey?: string }> {
  try {
    const value = await work();
    revalidatePath('/ops/billing/plans');
    return { ok: true, value };
  } catch (error) {
    if (error instanceof PlanError)
      return { ok: false, error: error.code, ...(error.featureKey ? { featureKey: error.featureKey } : {}) };
    throw error;
  }
}

/**
 * Saves a plan as a draft after the operator previewed it (AIV-P5-027). Operators only: anyone else gets a 403 and
 * nothing is saved.
 */
export async function createPlan(input: CreatePlanRequest): Promise<CreatePlanResult> {
  await platformOperator('plans.manage');
  const fields = createPlanSchema.parse(input);
  const result = await refusing(() => createDraftPlan(fields));
  return result.ok ? { ok: true, id: result.value } : result;
}

/**
 * Saves a draft's changes after the operator previewed them (AIV-P5-077). Operators only. A currency other than AED is
 * answered as its own code; anything else the schema refuses throws.
 */
export async function editPlan(input: EditPlanRequest): Promise<EditPlanResult> {
  await platformOperator('plans.manage');
  const parsed = editPlanSchema.safeParse(input);
  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => issue.path.at(-1) === 'currency'))
      return { ok: false, error: 'currency_invalid' };
    throw parsed.error;
  }
  const { planId, expectedUpdatedAt, fields, reason } = parsed.data;
  const result = await refusing(() => changeDraftPlan({ planId, expectedUpdatedAt, fields, reason }));
  return result.ok ? { ok: true } : result;
}

/** Puts a draft on sale with a reason; the operator's id is the session's, never the request's. */
export async function putOnSale(input: PutOnSaleRequest): Promise<PutOnSaleResult> {
  await platformOperator('plans.manage');
  const { planId, reason } = putOnSaleSchema.parse(input);
  const result = await refusing(() => putPlanOnSale(planId, reason));
  return result.ok ? { ok: true } : result;
}

/** Marks or unmarks the default plan with a reason (AIV-P5-042). Operators only. */
export async function setDefaultPlan(input: DefaultPlanRequest): Promise<DefaultPlanResult> {
  await platformOperator('plans.manage');
  const { planId, isDefault, reason } = defaultPlanSchema.parse(input);
  const result = await refusing(() => changeDefaultPlan(planId, isDefault, reason));
  return result.ok ? { ok: true } : result;
}

/** What deleting the plan would touch (AIV-P2-240). Writes nothing. */
export async function previewPlanRemoval(planId: string) {
  await platformOperator('plans.manage');
  const id = idSchema.parse(planId);
  return refusing(() => previewPlanDeletion(id));
}

export async function deletePlan(input: PlanRemovalRequest) {
  await platformOperator('plans.manage');
  const { planId, reason } = planRemovalSchema.parse(input);
  return refusing(() => removePlan(planId, reason));
}

export async function restorePlan(input: PlanRemovalRequest) {
  await platformOperator('plans.manage');
  const { planId, reason } = planRemovalSchema.parse(input);
  return refusing(() => restoreDeletedPlan(planId, reason));
}
