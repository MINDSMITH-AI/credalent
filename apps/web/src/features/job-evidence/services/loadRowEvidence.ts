'use server';

import { log } from '@credalent/observability';
import { JOB_SCOPED_ROLES } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { evidenceCards, type EvidenceCard } from '@/features/evidence-profile/domain/evidenceCards.ts';
import { getAssessment } from '@/server/assessment';
import { getEvidence } from '@/server/evidence';
import { getFiles } from '@/server/files';
import { getApprovedRubricReads } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';

const input = z.strictObject({ candidateId: z.uuid(), jobId: z.uuid() });

/**
 * One row of the Evidence page, opened: the candidate's evidence by competency as the profile builds it
 * (`evidenceCards`), read only when a person opens the row. Authorised as the page itself is: assessment's
 * `evidenceByCompetency` refuses interviewers and an ungranted job (a refusal is 'failed' here, as the page already
 * showed its 403), and a candidate not on the job's matrix reads nothing. Files open only for admins and recruiters
 * (AGENTS.md 1.9). Nothing here changes a score. The log line carries the job id only (AGENTS.md 1.2).
 */
export async function loadRowEvidence(
  raw: unknown,
): Promise<{ status: 'ready'; cards: EvidenceCard[] } | { status: 'failed' }> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { status: 'failed' };
  const { candidateId, jobId } = parsed.data;
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      const matrix = await getAssessment().evidenceByCompetency(ctx, jobId);
      if (matrix.status !== 'ranked' || !matrix.rows.some((r) => r.candidateId === candidateId)) return null;
      const latest = await getAssessment().getLatestAssessment(ctx, candidateId, jobId);
      // A result on another rubric version cites nothing against these columns.
      if (latest?.rubricVersionId !== matrix.rubricVersionId) return [];
      const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
      const names = new Map(
        rubric?.id === matrix.rubricVersionId ? rubric.competencies.map((c) => [c.id, c.name] as const) : [],
      );
      const evidence = await getEvidence().listEvidenceForCandidate(ctx, candidateId, jobId);
      const seesFiles = !JOB_SCOPED_ROLES.includes(ctx.role) && getFiles() !== null;
      return evidenceCards(latest.competencies, names, evidence, seesFiles);
    });
    const cards = result?.value;
    return cards ? { status: 'ready', cards } : { status: 'failed' };
  } catch (error) {
    unstable_rethrow(error);
    log.error(
      { area: 'job-evidence', jobId, 'error.type': error instanceof Error ? error.name : 'unknown' },
      'row evidence load failed',
    );
    return { status: 'failed' };
  }
}
