'use server';

// The Owner's monthly save (AIV-P2-223). The role and the pilot are checked here and again in server/operator.ts, and
// the draft is read again on the server. Amounts are never logged.
import { BusinessError } from '@credalent/ops';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { notInPilot, platformOperator, saveBusinessMonth } from '@/server/operator';
import { monthDraftSchema, readDraft, type MonthSaveResult } from '../domain/monthForm.ts';

export async function saveMonthFigures(input: unknown): Promise<MonthSaveResult> {
  await platformOperator('business.money');
  notInPilot();
  const draft = monthDraftSchema.safeParse(input);
  if (!draft.success) return { error: 'invalid' };
  const { fields, errors } = readDraft(draft.data);
  if (Object.keys(errors).length > 0) return { errors };
  try {
    await saveBusinessMonth({ month: draft.data.month, fields, reason: draft.data.reason });
  } catch (error) {
    if (error instanceof BusinessError) {
      if (error.code === 'month_ahead') return { errors: { month: 'month_ahead' } };
      if (error.code === 'reason_required') return { errors: { reason: 'reason' } };
      return { error: 'invalid' };
    }
    // A refused role is the framework's own 403.
    if (error instanceof Error && 'digest' in error) throw error;
    log.warn({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'month save failed');
    return { error: 'failed' };
  }
  revalidatePath('/ops/business', 'layout');
  return {};
}
