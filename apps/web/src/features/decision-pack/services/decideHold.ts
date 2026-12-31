'use server';

import { PackError } from '@credalent/decisions';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getDecisions } from '@/server/decisions';
import { inActiveWorkspace } from '@/server/workspace';
import { decideHoldSchema, type DecideHoldResult } from '../domain/pack.ts';
import { assertMayHire } from './mayHire.ts';

/**
 * Gives a held candidate their final decision (AIV-P1-515) through the decisions contract: admins and recruiters only,
 * audited with the previous decision. The stage follows as for a first recording (the worker, AIV-P2-012); no candidate is contacted. Logs ids and error names only.
 */
export async function decideHold(input: unknown): Promise<DecideHoldResult> {
  const parsed = decideHoldSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      const { packId, candidateId, decision } = parsed.data;
      await assertMayHire(ctx, packId, decision === 'hire' ? [candidateId] : []);
      return getDecisions().decideHold(ctx, parsed.data);
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof PackError) {
      if (error.code === 'pack_not_found') notFound();
      if (error.code === 'hire_recorded') return { ok: false, error: 'hired' };
      return { ok: false, error: error.code === 'not_held' ? 'not_held' : 'invalid' };
    }
    log.error(
      { area: 'decisions', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'decide hold failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  log.info({ area: 'decisions', packId: parsed.data.packId }, 'hold decided');
  revalidatePath('/app', 'layout');
  return { ok: true };
}
