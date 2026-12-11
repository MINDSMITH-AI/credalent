'use server';

import { IntakeError } from '@credalent/intake';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { inActiveWorkspace } from '@/server/workspace';
import {
  openRequestsSchema,
  removeSchema,
  restoreSchema,
  type Failure,
  type RemoveResult,
  type RestoreResult,
} from '../domain/removal.ts';

// AIV-P1-465. Intake authorises every job (admins and recruiters on it, `application.triage`) and audits each change
// with the member, time and reason; anyone else gets the 403 page. Nobody is contacted. Logs counts and error names
// only, never a name or the reason (AGENTS.md 1.2).

async function run<T>(write: () => Promise<{ value: T } | null>): Promise<T | Failure> {
  let result;
  try {
    result = await write();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof IntakeError) return { ok: false, error: 'refused' };
    log.error(
      { area: 'remove-from-job', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'removal failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  // The Inbox, its sidebar count, the ranking and the profile all read the new stage.
  revalidatePath('/app', 'layout');
  return result.value;
}

/** "Remove from job", after the preview and a reason. */
export async function removeFromJob(input: unknown): Promise<RemoveResult> {
  const parsed = removeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const result = await run(() => inActiveWorkspace((ctx) => getIntake().removeFromJob(ctx, parsed.data)));
  if ('ok' in result) return result;
  log.info(
    {
      area: 'remove-from-job',
      'credalent.intake.removed': result.removed.length,
      'credalent.intake.skipped': result.skipped.length,
      'credalent.evidence.requests_closed': result.requestsClosed,
    },
    'removed from job',
  );
  return { ok: true, removed: result.removed, skipped: result.skipped };
}

/** Undo, or "Restore to job". */
export async function restoreToJob(input: unknown): Promise<RestoreResult> {
  const parsed = restoreSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const result = await run(() => inActiveWorkspace((ctx) => getIntake().restoreToJob(ctx, parsed.data)));
  if ('ok' in result) return result;
  log.info({ area: 'remove-from-job', 'credalent.intake.restored': result.restored.length }, 'restored to job');
  return { ok: true, restored: result.restored };
}

/**
 * The preview's line "1 open evidence request is closed": how many of these people have one on their job.
 * shortcut: one evidence read per person (at most 50); add a batch read to evidence if previews grow slow.
 */
export async function countOpenRequests(input: unknown): Promise<number> {
  const parsed = openRequestsSchema.safeParse(input);
  if (!parsed.success) return 0;
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      let open = 0;
      for (const { candidateId, jobId } of parsed.data)
        if (await getEvidence().getOpenRequest(ctx, candidateId, jobId)) open += 1;
      return open;
    });
    return result?.value ?? 0;
  } catch (error) {
    unstable_rethrow(error);
    // The preview still works without the line; Confirm closes any open request either way.
    return 0;
  }
}
