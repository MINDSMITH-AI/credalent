'use server';

import { moderationDecisionSchema } from '@credalent/jobs';
import { revalidatePath } from 'next/cache';
import { decideListing as decide, platformOperator } from '@/server/operator';
import { listingIdsSchema, type DecideListingRequest } from '../domain/moderation.ts';

/**
 * An operator's decision on a flagged job listing (AIV-P5-026, #530). Operators only: anyone else gets a 403 and nothing
 * changes. The ids and the decision are checked here again, whatever the browser allowed; the operator comes from the
 * session, never from the caller.
 */
export async function decideListing(input: DecideListingRequest): Promise<void> {
  await platformOperator('listings.moderate');
  const { workspaceId, jobId, shown, ...decision } = input;
  await decide({
    ...listingIdsSchema.parse({ workspaceId, jobId, shown }),
    ...moderationDecisionSchema.parse(decision),
  });
  revalidatePath('/ops/moderation');
}
