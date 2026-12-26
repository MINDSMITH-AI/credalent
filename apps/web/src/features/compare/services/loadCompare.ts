import 'server-only';
import { skillGapState } from '@credalent/assessment';
import { JOB_SCOPED_ROLES, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { toCandidateRows } from '@/features/ranking/domain/ranking.ts';
import { bulkActionsFor } from '@/features/ranking/domain/selection.ts';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { enabledFlags } from '@/server/flags';
import { getAssessment } from '@/server/assessment';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { clientName, inActiveWorkspace } from '@/server/workspace';
import {
  MAX_COMPARE,
  MIN_COMPARE,
  parseIds,
  type CompareData,
  type CompareRow,
  type SkillCompareRow,
} from '../domain/compare.ts';

type JobRow = NonNullable<Awaited<ReturnType<ReturnType<typeof getJobs>['getJob']>>>;
type Applicant = Awaited<ReturnType<ReturnType<typeof getIntake>['listApplicationsForJob']>>[number];

/**
 * The comparison of a job's candidates (AIV-P1-047, Simple mode AIV-P1-265): the approved rubric's skills, heaviest
 * first, and the chosen candidates as the ranking shows them (match, verified share and proven level per skill), in rank
 * order. Nothing is scored or ranked here. 'forbidden' when a job-scoped member (hiring owner, interviewer) is not
 * granted the job; 'notFound' for a job the workspace does not have or a malformed id or id list: neither says whether
 * a record exists elsewhere. `tooFew` outside 2 to 10 candidates; 'notFound' too when one is not an applicant of this
 * job, and then nothing about anyone is read. Null with no workspace. Jobs, intake and assessment each check the member's
 * access to the job themselves; a refusal there renders the 403 page (`inActiveWorkspace`).
 */
export const loadCompare = (jobId: string, idsParam: unknown): Promise<CompareData | 'notFound' | 'forbidden' | null> =>
  withCompare(jobId, idsParam, async (ctx, { ids, job, chosen }): Promise<CompareData> => {
    const base = {
      jobId,
      jobTitle: job.title,
      // The ranking's `selected` holds application ids; only this job's are named.
      selectionHref: `${jobPageHref(jobId, 'candidates')}?selected=${chosen.map((a) => a.applicationId).join(',')}`,
    };
    if (ids.length < MIN_COMPARE || ids.length > MAX_COMPARE) return { ...base, status: 'tooFew' };

    const ranking = await getAssessment().listRanking(ctx, jobId);
    const versionId = ranking.status === 'awaiting_rubric' ? null : ranking.rubricVersionId;
    // Not authorised itself: `getJob` and `listRanking` above authorised this job for the member (as loadProfile does).
    const rubric = versionId && (await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId));
    const rows: CompareRow[] =
      rubric && rubric.id === versionId
        ? rubric.competencies
            .toSorted((a, b) => b.weightPercent - a.weightPercent)
            .map((c) => ({ competencyId: c.id, name: c.name, weightPercent: c.weightPercent, needed: c.levelNeeded }))
        : [];
    const names = new Map(rows.map((r) => [r.competencyId, r.name]));
    // Decided here from the member's role, not in the browser (AGENTS.md 1.3); the action re-checks on Confirm.
    const mayAdd = bulkActionsFor(ctx.role, enabledFlags()).includes('addToPack');
    const packs = mayAdd ? await getDecisions().listPacks(ctx, jobId) : null;
    const scores = (await getAssessment().listSkillScores(ctx, jobId)).filter((s) => ids.includes(s.candidateId));
    const asked = await getEvidence().listSkillAsks(ctx, jobId, ids);
    const skills = new Map<string, SkillCompareRow>();
    const mandatory = new Set<string>();
    for (const { candidateId, rows: own } of scores)
      for (const r of own) {
        const skill = skills.get(r.id) ?? {
          id: r.id,
          name: r.name,
          required: r.required,
          cells: {},
        };
        const before = asked.find((a) => a.candidateId === candidateId && a.skillId === r.id);
        skill.cells[candidateId] = { state: skillGapState(r, before), level: r.level };
        skills.set(r.id, skill);
        if (r.mandatory) mandatory.add(r.id);
      }
    return {
      ...base,
      status: 'ready',
      skills: [...skills.values()].toSorted((a, b) => Number(mandatory.has(b.id)) - Number(mandatory.has(a.id))),
      preparedAt: new Date(),
      rows,
      candidates: toCandidateRows(chosen, ranking.status === 'ranked' ? ranking.rows : [], (id) => names.get(id)),
      client: await clientName(ctx, job.clientId),
      packs:
        packs?.filter((p) => p.status === 'ready').map(({ id, name, candidateIds }) => ({ id, name, candidateIds })) ??
        null,
    };
  });

/** `loadCompare`'s 404 and 403 alone, for the page's title: Next runs it for every prefetched link (AIV-P1-709). */
export const loadCompareAccess = (jobId: string, idsParam: unknown): Promise<'ok' | 'notFound' | 'forbidden' | null> =>
  withCompare(jobId, idsParam, async () => 'ok' as const);

/** Opens the comparison for the member as `loadCompare` describes, then `read`s it in the same context. */
async function withCompare<T>(
  jobId: string,
  idsParam: unknown,
  read: (ctx: WorkspaceContext, opened: { ids: string[]; job: JobRow; chosen: Applicant[] }) => Promise<T>,
): Promise<T | 'notFound' | 'forbidden' | null> {
  const ids = parseIds(idsParam);
  if (!z.uuid().safeParse(jobId).success || !ids) return 'notFound';
  const result = await inActiveWorkspace(async (ctx): Promise<T | 'notFound' | 'forbidden'> => {
    const job = await getJobs().getJob(ctx, jobId);
    // Row-level security hides an ungranted job, so a job-scoped member learns nothing about a job they cannot see.
    if (!job) return JOB_SCOPED_ROLES.includes(ctx.role) ? 'forbidden' : 'notFound';
    const applicants = new Map((await getIntake().listApplicationsForJob(ctx, jobId)).map((a) => [a.personId, a]));
    const chosen = ids.flatMap((id) => applicants.get(id) ?? []);
    // SAFETY: someone who is not an applicant of this job (or is another workspace's person) is never read.
    if (chosen.length !== ids.length) return 'notFound';
    return read(ctx, { ids, job, chosen });
  });
  return result && result.value;
}
