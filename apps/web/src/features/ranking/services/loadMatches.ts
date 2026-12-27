import 'server-only';
import { LEFT_OUT_REASONS, MatchError } from '@credalent/assessment';
import { readJobEvidenceAsSystem } from '@credalent/evidence/composition';
import { log } from '@credalent/observability';
import { z } from 'zod';
import { citation } from '@/features/evidence-profile/domain/evidenceCards.ts';
import { getEvidence } from '@/server/evidence';
import { getFiles } from '@/server/files';
import { getJobs } from '@/server/jobs';
import { getMatchRuns } from '@/server/matching';
import { inActiveWorkspace } from '@/server/workspace';
import { isStale, type MatchData } from '../domain/matches.ts';

/**
 * The match list of one job (AIV-P2-153). `getMatch` authorises first: admins and recruiters only, so anyone else gets
 * the 403 page. 'noGuide' before the scoring guide is approved; 'notFound' for a malformed id; null with no workspace.
 */
export async function loadMatches(jobId: string): Promise<MatchData | 'noGuide' | 'notFound' | null> {
  if (!z.uuid().safeParse(jobId).success) return 'notFound';
  const result = await inActiveWorkspace(async (ctx): Promise<MatchData | 'noGuide'> => {
    let view;
    try {
      view = await getMatchRuns().getMatch(ctx, jobId);
    } catch (error) {
      if (error instanceof MatchError) return 'noGuide';
      throw error;
    }
    const jobs = new Map((await getJobs().listJobs(ctx)).map((j) => [j.id, j]));
    const job = jobs.get(jobId.toLowerCase());
    const people = new Map(view.people.map((p) => [p.candidateId, p]));
    // Authorised by `getMatch` above; only the people it listed are read.
    const read = await readJobEvidenceAsSystem(
      ctx.tx,
      ctx.workspaceId,
      view.results.map((r) => r.candidateId),
      jobId,
    );
    // A recruiter in a group is shown no source that entered through a job they do not see (ADR-029 point 11).
    const shown =
      ctx.reach &&
      new Set(
        (await getEvidence().describeSources(ctx, [...new Set(read.map((i) => i.sourceId))])).map(
          (source) => source.id,
        ),
      );
    const items = new Map(read.filter((i) => !shown || shown.has(i.sourceId)).map((i) => [i.id, i]));
    const files = getFiles() !== null;
    const now = new Date();
    return {
      jobId,
      jobTitle: job?.title ?? '',
      open: job !== undefined && job.stage !== 'closed',
      run: view.run && { active: view.run.active, stopped: view.run.stopped },
      eligible: view.eligible,
      checked: view.checked,
      waiting: view.notChecked.waiting,
      budgetUsedUp: view.notChecked.budget_used_up,
      couldNotRead: view.notChecked.could_not_read,
      rows: view.results.flatMap((scored) => {
        const person = people.get(scored.candidateId);
        if (!person) return [];
        const item = scored.cited && items.get(scored.cited.itemId);
        const { source } = item ?? {};
        return [
          {
            personId: person.candidateId,
            name: person.displayName,
            applied: person.arrived === 'applied_directly',
            elsewhere: person.latestOutcome && {
              outcome: person.latestOutcome.outcome,
              jobTitle: jobs.get(person.latestOutcome.jobId)?.title ?? '',
            },
            notAdvanced: person.notAdvanced,
            inInterview: person.inInterviewElsewhere,
            evidenced: scored.skills.filter((s) => s.proven > 0).length,
            competencyCount: scored.competencyCount,
            score: scored.notYetScored ? null : { backed: scored.backedScore, upTo: scored.upperBound },
            cited:
              item && source && !scored.notYetScored
                ? {
                    text: item.excerpt,
                    source: citation(source, item.excerptSpan),
                    href: source.url ?? (files && source.blobFileId ? `/api/files/${source.blobFileId}/link` : null),
                    claim: scored.cited?.claim === true,
                  }
                : null,
            stale: source !== undefined && !scored.notYetScored && isStale(source.capturedAt, now),
          },
        ];
      }),
      leftOut: LEFT_OUT_REASONS.flatMap((reason) =>
        view.leftOut[reason].length
          ? [{ reason, people: view.leftOut[reason].map((p) => ({ personId: p.candidateId, name: p.displayName })) }]
          : [],
      ),
    };
  });
  if (!result) return null;
  if (result.value !== 'noGuide')
    // Ids and counts only, never a name or a score (AGENTS.md 1.2).
    log.info({ area: 'candidates', jobId, 'credalent.assessment.ranked': result.value.rows.length }, 'matches listed');
  return result.value;
}
