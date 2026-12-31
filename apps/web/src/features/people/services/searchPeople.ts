'use server';

import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { log } from '@credalent/observability';
import { getIdentity } from '@/server/auth';
import { getDecisions } from '@/server/decisions';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { getCandidates } from '@/server/people';
import { workspaceAction } from '@/server/workspace';
import { tellApart } from '@/features/ranking/domain/tellApart.ts';
import {
  PAGE_SIZE,
  searchPeopleSchema,
  toAllPeopleRows,
  type AllPeoplePage,
  type SearchPeopleInput,
} from '../domain/allPeople.ts';

// AIV-P2-139: one page of everyone in the workspace. `candidate.view` with no job: admins and recruiters; a hiring owner
// or interviewer gets the 403 page before anything is read. The query is personal data: it arrives in the body, is
// matched in the database and is never logged. Three reads however many jobs there are, all under row-level security.
// SAFETY: mutation check: replaced workspaceAction's authorize with a no-op -> searchPeople.test.ts "403" failed
export const searchPeople = workspaceAction(
  'candidate.view',
  async (ctx, { query, page, archived, only = 'all' }: SearchPeopleInput): Promise<AllPeoplePage> => {
    // shortcut: every matching id is read, then paged; push the filter into one query when a workspace passes ~10,000.
    const ids =
      only === 'all'
        ? undefined
        : only === 'hired'
          ? await getDecisions().listHiredCandidateIds(ctx)
          : await getIntake().listPersonIds(ctx, only);
    const anyArchived =
      archived ||
      (await getCandidates().searchPeople(ctx, { query: '', offset: 0, limit: 1, archived: true })).total > 0;
    const { total, people } = await getCandidates().searchPeople(ctx, {
      ...(ids && { ids }),
      query,
      offset: page * PAGE_SIZE,
      limit: PAGE_SIZE,
      archived,
    });
    const applications = await getIntake().listApplicationsOfPeople(
      ctx,
      people.map((p) => p.id),
    );
    const jobs = (await getJobs().listJobs(ctx)).map((j) => ({
      id: j.id,
      title: j.title,
      closed: j.stage === 'closed',
      team: j.team,
      createdAt: j.createdAt,
    }));
    // Who archived them, by display name (AIV-P2-140), never their email. shortcut: one identity read per distinct member
    // named on the page (a handful in a pilot team); batch it through identity if a page names dozens.
    const members = new Map<string, string | null>();
    for (const id of new Set(people.flatMap((p) => (p.archivedBy ? [p.archivedBy] : []))))
      members.set(id, (await getIdentity().getUser(id, ctx))?.displayName ?? null);
    const named = people.map((p) => ({
      id: p.id,
      name: p.displayName === UNNAMED_APPLICANT ? null : p.displayName,
      createdAt: p.createdAt,
      archived:
        p.archivedAt && p.archiveReason
          ? { at: p.archivedAt, by: (p.archivedBy && members.get(p.archivedBy)) ?? null, reason: p.archiveReason }
          : null,
      wasArchivedAt: p.wasArchivedAt,
    }));
    // The count only: the query is personal data (AIV-P1-475).
    log.info({ area: 'people', 'people.count': people.length, 'people.total': total }, 'people searched');
    const rows = toAllPeopleRows(named, applications, jobs, ctx.reach !== undefined);
    // People of one name, told apart (AIV-P1-782). shortcut: among this page only; searching the name lists them together.
    const onPage = rows.map((r) => ({ personId: r.personId, name: r.name, addedAt: r.firstArrived }));
    const twins = [...tellApart(onPage).keys()];
    if (!twins.length) return { total, rows, anyArchived };
    const known = await getCandidates().getPeople(ctx, twins);
    const apart = tellApart(onPage.map((p) => ({ ...p, email: known.get(p.personId)?.emails[0] })));
    return {
      total,
      anyArchived,
      rows: rows.map((r) => {
        const namesake = apart.get(r.personId);
        return namesake ? { ...r, apart: namesake } : r;
      }),
    };
  },
  { input: searchPeopleSchema },
);
