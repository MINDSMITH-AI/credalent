'use server';

import { alertLinesSchema, type AlertLineChanges } from '@credalent/ops';
import { MIN_REASON_LENGTH } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { platformOperator, setAlertLines } from '@/server/operator';

const requestSchema = z.object({
  lines: alertLinesSchema.partial(),
  reason: z.string().trim().min(MIN_REASON_LENGTH).max(500),
});

/**
 * Stores the scoring quality alert lines with the operator's reason (AIV-P5-024). Operators who may run quality checks
 * only: anyone else gets a 403 and nothing changes. Changes no score, rubric or ranking.
 */
export async function saveAlertLines(input: { lines: AlertLineChanges; reason: string }): Promise<void> {
  await platformOperator('quality.run');
  const { lines, reason } = requestSchema.parse(input);
  await setAlertLines(lines, reason);
  revalidatePath('/ops/quality');
}
