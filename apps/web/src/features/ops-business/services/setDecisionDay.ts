'use server';

import { revalidatePath } from 'next/cache';
import { platformOperator, setBusinessDecisionDay } from '@/server/operator';
import { decisionDaySchema, type DecisionDayInput } from '../domain/decisionDay.ts';

/** Stores the decision day with the Owner's reason. Anyone else gets a 403 and nothing changes. */
export async function setDecisionDay(input: DecisionDayInput): Promise<void> {
  await platformOperator('business.money');
  await setBusinessDecisionDay(decisionDaySchema.parse(input));
  revalidatePath('/ops/business/pilot');
}
