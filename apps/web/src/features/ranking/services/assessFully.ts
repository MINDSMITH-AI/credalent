'use server';

import { EvidenceError } from '@credalent/evidence';
import { IntakeError, MAX_INBOX_MOVE } from '@credalent/intake';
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
 * A confirmed "Assess fully" (AIV-P2-161) in the active workspace. Someone still in the Inbox moves to full assessment,
 * as the Inbox's own action does; everyone held is released; evidence checks every person's job and the member's role
 * (admins and recruiters) and queues the work. A hiring owner or interviewer gets the 403 page; a person no longer on
 * that job is refused and nothing runs; a closed job is refused by evidence (AIV-P1-478). Logs counts and error names.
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
      const inbox: string[] = [];
      for (const jobId of done.keys()) {
        const onJob = await getIntake().listApplicationsForJob(ctx, jobId);
        const picked = new Set(todo.filter((t) => t.jobId === jobId).map((t) => t.candidateId));
        inbox.push(
          ...onJob
            .filter((a) => picked.has(a.personId) && (a.stage === 'new' || a.stage === 'first_pass_done'))
            .map((a) => a.applicationId),
        );
      }
      for (let i = 0; i < inbox.length; i += MAX_INBOX_MOVE)
        await getIntake().moveFromInbox(ctx, {
          applicationIds: inbox.slice(i, i + MAX_INBOX_MOVE),
          to: 'assessing',
        });
      // A person picked them, so anyone still held is released (AIV-P2-160).
      await getIntake().release(ctx, todo);
      await getEvidence().runFirstPass(ctx, todo);
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof EvidenceError || error instanceof IntakeError) return { ok: false, error: 'refused' };
    log.error({ area: 'candidates', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'assess failed');
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  log.info({ area: 'candidates', 'credalent.intake.applications': targets.length }, 'assessment queued');
  revalidatePath('/app', 'layout');
  return { ok: true };
}
