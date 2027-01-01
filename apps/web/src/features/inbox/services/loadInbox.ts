import 'server-only';
import { worthYourTime } from '@credalent/assessment';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import type { NewApplication } from '@credalent/intake';
import { log } from '@credalent/observability';
import type { WorkspaceContext } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { needsPerson } from '@/features/mcp/domain/progress.ts';
import { archiveNoteSince } from '@/features/people/domain/allPeople.ts';
import { liveJobCounts } from '@/features/ranking/domain/ranking.ts';
import { getAssessment } from '@/server/assessment';
import { getDecisions } from '@/server/decisions';
import { cvTitles } from '@/server/cvTitles';
import { env } from '@/server/env';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { toInbox, type InboxData, type InboxJob, type RowCv } from '../domain/inbox.ts';

/**
 * Removes "Was archived on …" where the archive began before the first application the recruiter in a group sees of the
 * person (her jobs' applications only): otherwise the row would say the person was known to another group.
 */
async function dropEarlierArchives(ctx: WorkspaceContext, applied: Map<string, NewApplication[]>) {
  const noted = [...applied.values()].flat().filter((a) => a.wasArchivedAt);
  if (noted.length === 0) return;
  const firstSeen = new Map<string, Date>();
  for (const a of await getIntake().listApplicationsOfPeople(ctx, [...new Set(noted.map((n) => n.personId))])) {
    const first = firstSeen.get(a.personId);
    if (!first || a.receivedAt < first) firstSeen.set(a.personId, a.receivedAt);
  }
  for (const [jobId, applications] of applied)
    applied.set(
      jobId,
      applications.map(({ wasArchivedAt, ...a }) => {
        const kept = archiveNoteSince(wasArchivedAt, firstSeen.get(a.personId));
        return kept ? { ...a, wasArchivedAt: kept } : a;
      }),
    );
}

/**
 * The Inbox (AIV-P1-021): each open job's applications at intake stage new or first pass done, with their first passes, folded into one row
 * per person. Only the active workspace's jobs and people are read: the request context sets the workspace, and
 * row-level security and each contract's job scope hold it (ADR-005). Null with no workspace. `needsLook`: also read
 * each job's CV statuses for "CV needs a look" (AIV-P1-267), who answered its evidence request (AIV-P1-276) and which
 * must-haves each unassessed CV mentions (AIV-P2-159, no model call); the Inbox page asks for it, the sidebar's count
 * does not.
 */
export async function loadInbox({ needsLook = false } = {}): Promise<InboxData | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    const jobs = (await getJobs().listJobs(ctx)).filter((job) => job.stage !== 'closed');
    const jobIds = jobs.map((job) => job.id);
    // Each read is for every open job at once, one after another: they share the request's transaction.
    // shortcut: every new application is read at once (the client pages through them 25 at a time), on every full load of
    // the recruiter app since the sidebar counts it, and twice on the Inbox page; add a cursor-paged read to intake and
    // assessment (and a count-only read for the sidebar) when a workspace holds thousands of new applications.
    const applied = await getIntake().listNewApplicationsForJobs(ctx, jobIds);
    // A hire stands whatever the stage of the record it was merged into (AIV-P1-799).
    for (const [jobId, hired] of await getDecisions().listHiresForJobs(ctx, [...applied.keys()]))
      applied.set(
        jobId,
        (applied.get(jobId) ?? []).filter((a) => a.personId !== hired),
      );
    // AIV-P2-219: a recruiter in a group is not told of an archive from before the first application she sees.
    if (ctx.reach) await dropEarlierArchives(ctx, applied);
    // AIV-P1-267: whose CV a person must read, for "CV needs a look", linked from Add CVs.
    const statuses = needsLook
      ? await getEvidence().listCvStatusesForJobs(
          ctx,
          new Map([...applied].map(([id, all]) => [id, [...new Set(all.map((a) => a.personId))]])),
        )
      : null;
    // AIV-P1-276: who answered the job's request, so their row reviews the answer instead of asking again.
    // shortcut: open requests only, so once a person closes an answered request the row asks for evidence again while
    // the profile still lists the answers; read the newest sent request per candidate (as `getRequestAnswers` does) if
    // recruiters close requests before acting on them.
    const requests = needsLook ? await getEvidence().listOpenRequestsForJobs(ctx, jobIds) : null;
    // The must-haves' names, from the approved scoring guide (the page's read; the sidebar's count skips it).
    const rubrics = needsLook ? await getJobs().listApprovedRubrics(ctx, jobIds) : null;
    // The sidebar counts people, whatever their first pass says.
    const firstPasses = needsLook ? await getAssessment().listFirstPassesForJobs(ctx, jobIds) : null;
    // AIV-P2-159: what the unassessed people's CVs mention, against each approved guide's must-haves.
    const terms = needsLook ? await getJobs().listMustHaveTerms(ctx, jobIds) : null;
    const unassessed = (jobId: string) => {
      const passes = firstPasses?.get(jobId);
      const done = new Set(passes?.status === 'ready' ? passes.firstPasses.map((f) => f.candidateId) : []);
      return (applied.get(jobId) ?? []).map((a) => a.personId).filter((id) => !done.has(id));
    };
    const mentions = terms
      ? await getEvidence().listCvMentionsForJobs(
          ctx,
          new Map(
            [...terms].map(([jobId, mustHaves]) => [jobId, { candidateIds: unassessed(jobId), mustHaves }] as const),
          ),
        )
      : null;
    const applicants = jobs.flatMap((job) => (applied.get(job.id) ?? []).map((a) => ({ ...a, job })));
    const titles = await cvTitles(
      ctx,
      applicants.map(({ personId, displayName, job }) => ({
        // The title's words are the job's, so a person on two jobs has one for each.
        key: `${job.id} ${personId}`,
        displayName,
        jobTitle: job.title,
        fileId: statuses?.get(job.id)?.find((s) => s.candidateId === personId)?.cv?.fileId,
      })),
    );
    const titled = (jobId: string, id: string) => {
      const title = titles.get(`${jobId} ${id}`);
      return title ? { title } : {};
    };
    // A CV just added has no source until the worker takes the arrival (AIV-P1-705): its row says it is being read, and
    // past the setting, that it is not read yet.
    // shortcut: with no source there is no "Try again"; queue the arrival's CV again from intake when pilot data shows
    // arrivals the worker never took.
    const arrived = (personId: string): RowCv | null => {
      const of = applicants.filter((a) => a.personId === personId && a.displayName === UNNAMED_APPLICANT);
      const at = of.flatMap((a) => a.arrivals.flatMap((r) => (r.cvHash ? [r.receivedAt.getTime()] : [])));
      if (at.length === 0) return null;
      return { status: Math.max(...at) < Date.now() - env().CV_PARSE_STUCK_MINUTES * 60_000 ? 'not_read' : 'reading' };
    };
    const cvOf = (jobId: string): Map<string, RowCv> => {
      const statusOf = new Map((statuses?.get(jobId) ?? []).map((s) => [s.candidateId, s]));
      return new Map(
        unassessed(jobId).flatMap((id): [string, RowCv][] => {
          const status = statusOf.get(id);
          if (status && needsPerson(status)) {
            const failed = status.cv?.status === 'failed' ? status.cv.sourceId : undefined;
            const state = status.cv?.stuck ? 'not_read' : 'needs_look';
            const unreadable = status.cv?.status === 'unreadable' && { unreadable: true as const };
            return [
              [id, { status: state, ...(failed && { retrySourceId: failed }), ...unreadable, ...titled(jobId, id) }],
            ];
          }
          const read = status?.cv?.status;
          const found = mentions?.get(jobId)?.get(id);
          // Someone held keeps what their CV mentions while a match run's parse of it waits (AIV-P2-251).
          const held = (applied.get(jobId) ?? []).some((a) => a.personId === id && a.held);
          if ((read === 'pending' || read === 'waiting') && !(held && found?.fromCv && found.mustHaves.length))
            return [[id, { status: 'reading', ...titled(jobId, id) }]];
          // No CV at all reads as today's row, never as "Not mentioned".
          if (found?.mustHaves.length && (found.fromCv || read === 'parsed' || read === 'read'))
            return [[id, { status: 'mentions', mustHaves: found.mustHaves }]];
          const waiting = status && !status.cv ? arrived(id) : null;
          return waiting ? [[id, waiting]] : [];
        }),
      );
    };
    const loaded = jobs.map((job): InboxJob => {
      const rubric = rubrics?.get(job.id);
      return {
        id: job.id,
        title: job.title,
        applications: applied.get(job.id) ?? [],
        firstPasses: firstPasses?.get(job.id) ?? { status: 'awaiting_rubric' },
        needsLook: new Set((statuses?.get(job.id) ?? []).filter(needsPerson).map((s) => s.candidateId)),
        answered: new Set(
          (requests?.get(job.id) ?? []).filter((r) => r.status === 'answered').map((r) => r.candidateId),
        ),
        requests: new Map((requests?.get(job.id) ?? []).map((r) => [r.candidateId, r.state])),
        ...(rubric && { competencyNames: new Map(rubric.competencies.map((c) => [c.id, c.name])) }),
        cv: cvOf(job.id),
      };
    });
    // The page's "In N jobs" (admins and recruiters, who alone reach it), in one read; the sidebar's count skips it.
    const ids = [...new Set(loaded.flatMap((job) => job.applications.map((a) => a.personId)))];
    return { loaded, live: needsLook ? liveJobCounts(await getIntake().listApplicationsOfPeople(ctx, ids)) : {} };
  });
  return result && toInbox(result.value.loaded, worthYourTime, result.value.live);
}

/**
 * The sidebar's "Inbox 20": the people with a new application, the Inbox's "Everyone N" and My desk's "N new applications"
 * (AIV-P1-489); null when it cannot be read (the page says why).
 */
// shortcut: counted when the shell renders, so it is stale until the next full load, as the Interviews count is.
export async function countNewApplications(load: typeof loadInbox): Promise<number | null> {
  try {
    return (await load())?.rows.length ?? null;
  } catch (error) {
    // Next's redirect (no session) and 403 signals pass through.
    unstable_rethrow(error);
    log.error({ area: 'inbox', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'count failed');
    return null;
  }
}
