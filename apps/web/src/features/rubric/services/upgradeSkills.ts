'use server';

import { JobError, REASON_MAX } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import type { UpgradeResult } from '../domain/rubric.ts';

const input = z.object({ jobId: z.uuid(), reason: z.string().trim().min(1).max(REASON_MAX) });

/**
 * "Upgrade to version N", confirmed with a reason (AIV-P1-560): a new draft version on the newest catalogue version,
 * which needs its own approval. The jobs module authorises `rubric.edit` (anyone else gets the 403 page) and audits it.
 */
export async function upgradeSkills(raw: z.input<typeof input>): Promise<UpgradeResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: 'failed' };
  const { jobId, reason } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace((ctx) => getJobs().confirmSkillUpgrade(ctx, jobId, reason));
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof JobError && error.code === 'skill_upgrade_open') return { error: 'open' };
    // The name and code only: an error's detail can repeat the reason typed (AGENTS.md 1.2).
    log.error(
      {
        area: 'rubric',
        'error.type': error instanceof Error ? error.name : 'unknown',
        'error.code': error instanceof JobError ? error.code : undefined,
      },
      'skill upgrade failed',
    );
    return { error: 'failed' };
  }
  if (!result) forbidden();
  revalidatePath(`/app/jobs/${jobId}`, 'layout');
  return { ok: true };
}
