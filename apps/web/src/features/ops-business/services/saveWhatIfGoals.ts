'use server';

import { revalidatePath } from 'next/cache';
import { businessBook, notInPilot, platformOperator, saveBusinessMonth } from '@/server/operator';
import { addMonths, monthOf } from '../domain/months.ts';
import { saveGoalsSchema } from '../domain/whatIf.ts';

/**
 * "Use as goals" (AIV-P2-224): an Owner saves next month's goals with a reason, audited. It changes no plan or price.
 * The month is worked out here, and what is already typed for it is kept.
 */
export async function saveWhatIfGoals(input: unknown): Promise<void> {
  await platformOperator('business.money');
  notInPilot();
  const { goals, reason } = saveGoalsSchema.parse(input);
  const book = await businessBook();
  const month = addMonths(monthOf(book.today), 1);
  const found = book.months.find((row) => row.month === month);
  // Invented figures are never carried into a month a person has saved.
  const kept = found?.example ? undefined : found;
  await saveBusinessMonth({
    month,
    reason,
    fields: {
      costs: kept?.costs ?? null,
      bankMinor: kept?.bankMinor ?? null,
      spend: kept?.spend ?? null,
      goals,
    },
  });
  revalidatePath('/ops/business', 'layout');
}
