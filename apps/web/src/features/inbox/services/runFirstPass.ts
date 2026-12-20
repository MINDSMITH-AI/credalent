'use server';

import { EvidenceError } from '@credalent/evidence';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { offJob } from '@/features/ranking/domain/ranking.ts';
import { getAssessment } from '@/server/assessment';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { inActiveWorkspace } from '@/server/workspace';
import { firstPassSchema, type FirstPassResult } from '../domain/firstPass.ts';

/**
 * A confirmed "Run first pass on N" (AIV-P1-333) in the active workspace: evidence checks every person's job and the
 * member's role (admins and recruiters) before it queues any assessment, and audits each. A hiring owner or interviewer
 * gets the 403 page; a person no longer on that job is refused and nothing runs; a closed job is refused by evidence
 * (AIV-P1-478). Logs the count and error names only.
 */
export async function runFirstPass(input: unknown): Promise<FirstPassResult> {
  const parsed = firstPassSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      // A person removed from the job or withdrawn since the preview is refused, so a stale tab assesses no one who left
      // (AGENTS.md 1.5). Read first: it also refuses job-scoped roles (no job named), even when every target is done.
      // SAFETY: mutation check: dropped this refusal -> runFirstPass.test.ts "refuses a person removed" failed
      const applications = await getIntake().listApplicationsOfPeople(ctx, [
        ...new Set(parsed.data.targets.map((t) => t.candidateId)),
      ]);
      const gone = parsed.data.targets.some((t) =>
        applications.some((a) => a.personId === t.candidateId && a.jobId === t.jobId && offJob(a.stage)),
      );
      if (gone) throw new EvidenceError('not_found');
      // Safe to confirm twice (AIV-P1-496): a person whose first pass is stored since the preview is left out, so a
      // second confirm queues and audits nothing for them. `listFirstPasses` checks the job and the member's scope.
      // shortcut: a run still queued, not yet stored, is queued again; read evidence's open mapping requests here if
      // recruiters confirm twice within the worker's delay.
      const done = new Map<string, Set<string>>();
      for (const jobId of new Set(parsed.data.targets.map((t) => t.jobId))) {
        const passes = await getAssessment().listFirstPasses(ctx, jobId);
        done.set(
          jobId,
          new Set(passes.status === 'awaiting_rubric' ? [] : passes.firstPasses.map((f) => f.candidateId)),
        );
      }
      const todo = parsed.data.targets.filter((t) => !done.get(t.jobId)?.has(t.candidateId));
      if (todo.length === 0) return undefined;
      // A person picked them, so a held one is released first (AIV-P2-160).
      await getIntake().release(ctx, todo);
      return getEvidence().runFirstPass(ctx, todo);
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof EvidenceError) return { ok: false, error: 'refused' };
    log.error({ area: 'inbox', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'first pass failed');
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  log.info({ area: 'inbox', 'credalent.intake.applications': parsed.data.targets.length }, 'first pass queued');
  revalidatePath('/app', 'layout');
  return { ok: true };
}
