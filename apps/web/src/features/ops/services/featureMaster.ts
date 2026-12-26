'use server';

import { FeatureError } from '@credalent/billing';
import { revalidatePath } from 'next/cache';
import { addFeatureToMaster, editFeatureInMaster, platformOperator } from '@/server/operator';
import {
  addFeatureSchema,
  editFeatureSchema,
  type AddFeatureRequest,
  type EditFeatureRequest,
  type FeatureResult,
} from '../domain/featureMaster.ts';

/** An expected refusal comes back as its code; anything else is a failure and throws. */
async function refusing(work: () => Promise<void>): Promise<FeatureResult> {
  try {
    await work();
  } catch (error) {
    if (error instanceof FeatureError) return { ok: false, error: error.code };
    throw error;
  }
  revalidatePath('/ops/billing/features');
  return { ok: true };
}

/**
 * Adds a feature to the master after the operator confirmed it with a reason (AIV-P5-039). Operators only: anyone else
 * gets a 403 and nothing changes.
 */
export async function addFeature(input: AddFeatureRequest): Promise<FeatureResult> {
  await platformOperator('plans.manage');
  const { reason, ...feature } = addFeatureSchema.parse(input);
  return refusing(() => addFeatureToMaster(feature, reason));
}

/** Edits a feature's label, group, type or routes, never its key: a request with a field it does not know is refused. */
export async function editFeature(input: EditFeatureRequest): Promise<FeatureResult> {
  await platformOperator('plans.manage');
  const { key, reason, ...fields } = editFeatureSchema.parse(input);
  return refusing(() => editFeatureInMaster(key, fields, reason));
}
