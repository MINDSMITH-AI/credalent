import 'server-only';
import { isSkillGap, skillGapState } from '@credalent/assessment';
import { log } from '@credalent/observability';
import { ForbiddenError, JOB_SCOPED_ROLES } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getAssessment } from '@/server/assessment';
import { getEvidence } from '@/server/evidence';
import { getInterviews } from '@/server/interviews';
import { getApprovedRubricReads } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { citation } from '../domain/evidenceCards.ts';
import type { SkillQuestion } from '../domain/skillQuestions.ts';

/**
 * The skill questions of one interview (AIV-P1-564): a question per gap in a skill under the interview's competencies,
 * mandatory first. Read on the interview's own rubric version; the interviews module decides who sees the interview and
 * assessment and evidence check `candidate.view` on the job. A job-scoped member gets sources and limits, never the
 * quoted lines of a file (AGENTS.md 1.9). 'failed' shows a plain retry; the log line carries no candidate value.
 */
export async function loadSkillQuestions(interviewId: string): Promise<SkillQuestion[] | 'failed'> {
  if (!z.uuid().safeParse(interviewId).success) return [];
  try {
    const result = await inActiveWorkspace(async (ctx): Promise<SkillQuestion[]> => {
      const interview = await getInterviews().getInterview(ctx, interviewId);
      if (!interview) return [];
      const { candidateId, jobId } = interview;
      const latest = await getAssessment().getLatestAssessment(ctx, candidateId, jobId);
      if (!latest?.skillScore || latest.rubricVersionId !== interview.rubricVersionId) return [];
      const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
      if (rubric?.id !== interview.rubricVersionId) return [];
      const covered = new Set(
        rubric.competencies.filter((c) => interview.competencyIds.includes(c.id)).map((c) => c.name),
      );
      const inRound = new Set(
        (rubric.skills ?? [])
          .filter((s) => s.competencies.some((name) => covered.has(name)))
          .map((s) => `${s.source}:${s.skillKey}`),
      );
      const gaps = latest.skillScore.rows.filter((r) => inRound.has(r.id) && isSkillGap(r));
      if (gaps.length === 0) return [];
      const asked = await getEvidence().listSkillAsks(ctx, jobId, [candidateId]);
      const evidence = await getEvidence().listEvidenceForCandidate(ctx, candidateId, jobId);
      const quotes = !JOB_SCOPED_ROLES.includes(ctx.role);
      return gaps
        .toSorted((a, b) => Number(b.mandatory) - Number(a.mandatory))
        .map((r) => ({
          id: r.id,
          name: r.name,
          mandatory: r.mandatory,
          required: r.required,
          state: skillGapState(
            r,
            asked.find((a) => a.skillId === r.id),
          ),
          citations: r.citations.flatMap((c) => {
            const item = evidence.find((i) => i.id === c.itemId);
            return item
              ? [
                  {
                    key: `${c.itemId}:${c.start}`,
                    source: citation(item.source, item.excerptSpan),
                    limit: item.limit,
                    quote: quotes ? item.excerpt.slice(c.start, c.end) : null,
                  },
                ]
              : [];
          }),
        }));
    });
    return result?.value ?? [];
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) return [];
    log.warn(
      { area: 'skill-questions', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'skill questions not read',
    );
    return 'failed';
  }
}
