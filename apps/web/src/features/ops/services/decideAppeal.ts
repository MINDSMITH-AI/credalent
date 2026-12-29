'use server';

import { appealDecisionSchema } from '@credalent/jobs';
import { revalidatePath } from 'next/cache';
import { decideListingAppeal, platformOperator } from '@/server/operator';
import { appealIdsSchema, type DecideAppealRequest } from '../domain/moderation.ts';

/** An operator's decision on an owner's appeal (AIV-P5-062). Operators only, checked again here, as `decideListing` is. */
export async function decideAppeal(input: DecideAppealRequest): Promise<void> {
  await platformOperator('listings.moderate');
  const { outcome, reason, ...ids } = input;
  await decideListingAppeal({ ...appealIdsSchema.parse(ids), ...appealDecisionSchema.parse({ outcome, reason }) });
  revalidatePath('/ops/moderation');
}
