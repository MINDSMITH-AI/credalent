'use server';

import { isSkillGap } from '@credalent/assessment';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getAssessment } from '@/server/assessment';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads } from '@/server/jobs';
import { jobWorkedOn } from '@/server/reachJob';
import { workspaceAction } from '@/server/workspace';
import { draftInput, gapPeople, type DraftInput, type DraftOutcome, type GapPreview } from '../domain/gaps.ts';

const failed = (area: string, error: unknown) =>
  // The name only: an error's detail could repeat a name or a claim (AGENTS.md 1.2).
  log.warn({ area: 'job-evidence', 'error.type': error instanceof Error ? error.name : 'unknown' }, area);

/** The job's applicants who may be asked: not removed, not archived, not hired. */
const askable = async (ctx: WorkspaceContext, jobId: string) => {
  const hired = (await getDecisions().listHiresForJobs(ctx, [jobId])).get(jobId.toLowerCase());
  return new Map(
    (await getIntake().listApplicationsForJob(ctx, jobId))
      .filter((a) => a.stage !== 'removed' && !a.archivedAt && a.personId !== hired)
      .map((a) => [a.personId, a.displayName] as const),
  );
};

const preview = workspaceAction(
  'candidate.create',
  async (ctx, { jobId }: { jobId: string }): Promise<GapPreview> => {
    const ranking = await getAssessment().listRanking(ctx, jobId);
    if (ranking.status !== 'ranked') return { status: 'ready', people: [] };
    // Read only after listRanking authorised the job.
    const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    const names = await askable(ctx, jobId);
    const skills = await getAssessment().listSkillScores(ctx, jobId);
    const asked = await getEvidence().listSkillAsks(ctx, jobId, [...names.keys()]);
    const open = await getEvidence().listOpenRequests(ctx, jobId);
    return {
      status: 'ready',
      people: gapPeople({
        ranking: ranking.rows,
        skills,
        isGap: isSkillGap,
        asked,
        // An unsent draft counts: it is opened from the candidate's own row, not drafted twice.
        open: new Set(open.map((r) => r.candidateId)),
        names,
        competencies: new Map(
          rubric?.id === ranking.rubricVersionId ? rubric.competencies.map((c) => [c.id, c.name] as const) : [],
        ),
      }),
    };
  },
  { input: z.object({ jobId: z.uuid() }), resource: jobWorkedOn },
);

/**
 * "Draft requests for the gaps that matter most" (AIV-P2-119): who would be asked what, and who is skipped and why. A
 * preview only: it reads and stores nothing (AGENTS.md 1.5). Admins and recruiters; anyone else gets the 403 page.
 */
export async function loadGapPreview(input: { jobId: string }): Promise<GapPreview> {
  try {
    return await preview(input);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    failed('gap preview failed', error);
    return { status: 'failed' };
  }
}

const draft = workspaceAction(
  'candidate.create',
  async (ctx, { jobId, picks }: DraftInput): Promise<DraftOutcome> => {
    // Read before the drafts, so their audit entries stay the transaction's last statements (AGENTS.md 3.6).
    const names = await askable(ctx, jobId);
    const { drafted, skipped } = await getEvidence().createDraftRequests(ctx, jobId, picks);
    return {
      status: 'drafted',
      candidates: drafted.map((id) => ({ candidateId: id, name: names.get(id) ?? null })),
      skipped: skipped.map(({ candidateId, reason }) => ({ name: names.get(candidateId) ?? null, reason })),
    };
  },
  { input: draftInput, resource: jobWorkedOn },
);

/**
 * The preview's confirm: the ticked asks become drafts, all in one transaction. Nothing is sent: the person then reads
 * each message in the send preview. The evidence module authorises, refuses anything off the approved rubric and audits
 * each draft.
 */
export async function draftGapRequests(input: DraftInput): Promise<DraftOutcome> {
  try {
    const outcome = await draft(input);
    revalidatePath('/app', 'layout');
    return outcome;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    failed('gap drafts failed', error);
    return { status: 'failed' };
  }
}
