import 'server-only';
import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { getAssessment } from '@/server/assessment';
import { getEvidence } from '@/server/evidence';
import { getFiles } from '@/server/files';
import { getApprovedRubricReads } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { answerRows, type AnswersView } from '../domain/answers.ts';

/**
 * "Answers to your request" (AIV-P1-276) for the candidate's job: null when no request was sent (the block is absent),
 * 'failed' when the read failed (the block says so and offers "Try again"). The evidence module authorises every role
 * granted the job and gives the file id and link to admins and recruiters only; the file's name is read for them only.
 */
export async function loadAnswers(candidateId: string, jobId: string): Promise<AnswersView | null | 'failed'> {
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      const answers = await getEvidence().getRequestAnswers(ctx, candidateId, jobId);
      if (!answers) return null;
      const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
      const latest = await getAssessment().getLatestAssessment(ctx, candidateId, jobId);
      const evidence = await getEvidence().listEvidenceForCandidate(ctx, candidateId, jobId);
      const fileIds = answers.rows.flatMap((r) => (r.fileId ? [r.fileId] : []));
      const fileNames = fileIds.length ? ((await getFiles()?.files.fileNames(ctx, fileIds)) ?? new Map()) : new Map();
      return answerRows(
        answers,
        new Map(rubric?.competencies.map((c) => [c.id, c.name] as const)),
        latest?.rubricVersionId === rubric?.id ? (latest?.competencies ?? []) : [],
        evidence,
        fileNames,
      );
    });
    return result?.value ?? null;
  } catch (error) {
    // A 403 or a redirect to sign-in is the page's own answer, not this block's.
    unstable_rethrow(error);
    // Ids and the error's type only (AGENTS.md 1.2).
    log.error(
      { area: 'evidence-profile', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'answers load failed',
    );
    return 'failed';
  }
}
