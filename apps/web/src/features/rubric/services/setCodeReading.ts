'use server';

import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';

const input = z.object({ jobId: z.uuid(), on: z.boolean() });

/**
 * Turns the reading of candidates' own code on or off for the job (AIV-P1-194). The jobs module allows an admin or
 * recruiter on an open job (anyone else gets the 403 page) and audits it.
 */
export async function setCodeReading(raw: z.input<typeof input>): Promise<{ ok: boolean }> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false };
  const { jobId, on } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace((ctx) => getJobs().setCodeReading(ctx, jobId, on));
  } catch (error) {
    unstable_rethrow(error);
    log.error(
      { area: 'rubric', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'code reading change failed',
    );
    return { ok: false };
  }
  if (!result) forbidden();
  revalidatePath(`/app/jobs/${jobId}`, 'layout');
  return { ok: true };
}
