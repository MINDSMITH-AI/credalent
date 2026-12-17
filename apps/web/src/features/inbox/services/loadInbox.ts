import 'server-only';
import { worthYourTime } from '@credalent/assessment';
import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { needsPerson } from '@/features/mcp/domain/progress.ts';
import { liveJobCounts } from '@/features/ranking/domain/ranking.ts';
import { getAssessment } from '@/server/assessment';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { toInbox, type InboxData, type InboxJob } from '../domain/inbox.ts';

/**
 * The Inbox (AIV-P1-021): each open job's applications at intake stage new or first pass done, with their first passes, folded into one row
 * per person. Only the active workspace's jobs and people are read: the request context sets the workspace, and
 * row-level security and each contract's job scope hold it (ADR-005). Null with no workspace. `needsLook`: also read
 * each job's CV statuses for "CV needs a look" (AIV-P1-267) and who answered its evidence request (AIV-P1-276); the
 * Inbox page asks for it, the sidebar's count does not.
 */
export async function loadInbox({ needsLook = false } = {}): Promise<InboxData | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    const jobs = (await getJobs().listJobs(ctx)).filter((job) => job.stage !== 'closed');
    const loaded: InboxJob[] = [];
    // shortcut: two reads per open job (five, and the whole read twice, on the Inbox page: the sidebar's count reads it
    // without CV statuses), and every new application is read at once (the client pages through them 25 at a time), on
    // every full load of the recruiter app since the sidebar counts it; add one cross-job, cursor-paged read to intake and
    // assessment (and a count-only read for the sidebar) when a workspace runs dozens of open jobs or thousands of new
    // applications. The approved rubric names are one read per open job too: make it one rubric read for all open
    // jobs when that grows.
    for (const job of jobs) {
      const applications = await getIntake().listNewApplications(ctx, job.id);
      // AIV-P1-267: whose CV a person must read, for "CV needs a look", linked from Add CVs.
      const statuses = needsLook
        ? await getEvidence().listCvStatuses(ctx, job.id, [...new Set(applications.map((a) => a.personId))])
        : [];
      // AIV-P1-276: who answered the job's request, so their row reviews the answer instead of asking again.
      // shortcut: open requests only, so once a person closes an answered request the row asks for evidence again while
      // the profile still lists the answers; read the newest sent request per candidate (as `getRequestAnswers` does) if
      // recruiters close requests before acting on them.
      const requests = needsLook ? await getEvidence().listOpenRequests(ctx, job.id) : [];
      // The must-haves' names, from the approved scoring guide (the page's read; the sidebar's count skips it). Read only
      // after listNewApplications authorised the job: approvedRubric lifts the job scope.
      const rubric = needsLook ? await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, job.id) : null;
      loaded.push({
        id: job.id,
        title: job.title,
        applications,
        firstPasses: await getAssessment().listFirstPasses(ctx, job.id),
        needsLook: new Set(statuses.filter(needsPerson).map((s) => s.candidateId)),
        answered: new Set(requests.filter((r) => r.status === 'answered').map((r) => r.candidateId)),
        ...(rubric && { competencyNames: new Map(rubric.competencies.map((c) => [c.id, c.name])) }),
      });
    }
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
