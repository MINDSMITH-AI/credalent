'use server';

import { EvidenceError } from '@credalent/evidence';
import { IntakeError } from '@credalent/intake';
import { JobClosedError } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { getAssessment } from '@/server/assessment';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { inActiveWorkspace } from '@/server/workspace';
import { assessSchema, type AssessResult } from '../domain/assessFully.ts';
import { offJob } from '../domain/ranking.ts';

/**
 * A confirmed "Assess fully" (AIV-P2-161) in the active workspace. Held people go to intake, which releases them (that
 * queues their work) and moves anyone still in the Inbox; with nobody held, evidence queues the work. Both check every
 * person's job and the member's role (admins and recruiters). A hiring owner or interviewer gets the 403 page; a person
 * no longer on that job is refused and nothing runs; a closed job is refused (AIV-P1-478). Logs counts and error names.
 */
export async function assessFully(input: unknown): Promise<AssessResult> {
  const parsed = assessSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { targets } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      // A person removed from the job or withdrawn since the preview is refused, so a stale tab assesses no one who left
      // (AGENTS.md 1.5). Read first: it also refuses job-scoped roles (no job named), even when every target is done.
      // SAFETY: mutation check: dropped this refusal -> assessFully.test.ts "refuses a person removed" failed
      const applications = await getIntake().listApplicationsOfPeople(ctx, [
        ...new Set(targets.map((t) => t.candidateId)),
      ]);
      const gone = applications.some(
        (a) => offJob(a.stage) && targets.some((t) => a.personId === t.candidateId && a.jobId === t.jobId),
      );
      if (gone) throw new EvidenceError('not_found');
      // Safe to confirm twice (AIV-P1-496): a person whose first pass is stored since the preview is left out, so a
      // second confirm queues nothing for them. `listFirstPasses` checks the job and the member's scope.
      // shortcut: a run still queued, not yet stored, is queued again; read evidence's open mapping requests here if
      // recruiters confirm twice within the worker's delay.
      const done = new Map<string, Set<string>>();
      for (const jobId of new Set(targets.map((t) => t.jobId))) {
        const passes = await getAssessment().listFirstPasses(ctx, jobId);
        done.set(
          jobId,
          new Set(passes.status === 'awaiting_rubric' ? [] : passes.firstPasses.map((f) => f.candidateId)),
        );
      }
      const todo = targets.filter((t) => !done.get(t.jobId)?.has(t.candidateId));
      if (todo.length === 0) return;
      const held: typeof todo = [];
      for (const jobId of done.keys()) {
        const onJob = await getIntake().listApplicationsForJob(ctx, jobId);
        held.push(
          ...todo.filter((t) => t.jobId === jobId && onJob.some((a) => a.personId === t.candidateId && a.held)),
        );
      }
      // One use case, so its audit entry is the last write (AGENTS.md 3.6). Releasing queues a held person's work
      // (AIV-P2-160), and anyone listed beside them was released, so queued, since the preview.
      // SAFETY: mutation check: also passed `todo` to runFirstPass -> assessFully.test.ts "queues a held person once" failed
      if (held.length > 0) await getIntake().assessFully(ctx, held);
      else await getEvidence().runFirstPass(ctx, todo);
    });
  } catch (error) {
    unstable_rethrow(error);
    // JobClosedError is a ForbiddenError: a closed job is a refused run, not the 403 page.
    if (error instanceof EvidenceError || error instanceof IntakeError || error instanceof JobClosedError)
      return { ok: false, error: 'refused' };
    if (error instanceof ForbiddenError) forbidden();
    log.error({ area: 'candidates', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'assess failed');
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  log.info({ area: 'candidates', 'credalent.intake.applications': targets.length }, 'assessment queued');
  revalidatePath('/app', 'layout');
  return { ok: true };
}
