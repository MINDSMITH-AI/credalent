import 'server-only';
import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { getEvidence } from '@/server/evidence';
import { getApprovedRubricReads } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { toldUsRows, type ToldUsView } from '../domain/toldUs.ts';

/**
 * "You told us" (AIV-P2-163) for the candidate's job: null when no sent request asked a question (the block is absent),
 * 'failed' when the read failed. The evidence module authorises every role granted the job and gives file ids and links
 * to a member who may open raw files only (AGENTS.md 1.9).
 */
export async function loadToldUs(candidateId: string, jobId: string): Promise<ToldUsView | null | 'failed'> {
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      const found = await getEvidence().getQuestionAnswers(ctx, candidateId, jobId);
      if (!found) return null;
      // A work sample's competency by name: read only now the evidence module has authorised the job.
      const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
      return toldUsRows(found, new Map(rubric?.competencies.map((c) => [c.id, c.name] as const)));
    });
    return result?.value ?? null;
  } catch (error) {
    // A 403 or a redirect to sign-in is the page's own answer, not this block's.
    unstable_rethrow(error);
    // The error's type only (AGENTS.md 1.2).
    log.error(
      { area: 'evidence-profile', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'told us load failed',
    );
    return 'failed';
  }
}
