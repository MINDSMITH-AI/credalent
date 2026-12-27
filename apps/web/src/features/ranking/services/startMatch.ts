'use server';

import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { jobAddedTo } from '@/server/reachJob';
import { getMatchRuns } from '@/server/matching';
import { workspaceAction } from '@/server/workspace';

const startSchema = z.strictObject({ jobId: z.uuid() });

/** Starts the match run, or returns the one going on (AIV-P2-021): admins and recruiters; anyone else gets the 403. */
const start = workspaceAction(
  'candidate.create',
  async (ctx, input: z.infer<typeof startSchema>) => getMatchRuns().startMatchRun(ctx, input.jobId),
  { input: startSchema, resource: jobAddedTo },
);

export async function startMatch(jobId: string): Promise<{ ok: boolean }> {
  if (!startSchema.safeParse({ jobId }).success) return { ok: false };
  try {
    await start({ jobId });
  } catch (error) {
    unstable_rethrow(error);
    log.error(
      { area: 'candidates', jobId, 'error.type': error instanceof Error ? error.name : 'unknown' },
      'match not started',
    );
    return { ok: false };
  }
  revalidatePath(`/app/jobs/${jobId}/add-from-candidates`);
  return { ok: true };
}
