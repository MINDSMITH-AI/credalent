import type { JobRanking } from '@credalent/assessment';
import { NOT_YET_ASSESSED, type Stage } from '@credalent/intake';

// AIV-P1-321: the one place that says who is assessed on a job and who is still to assess. The Inbox, My desk, the Jobs
// list, Candidates and the ranking all read it, so a number never differs between two pages (AGENTS.md 1.7). A person is
// assessed when the job's ranking holds a current assessment of them (the approved rubric version's latest result); a
// job still waiting for its scoring guide has assessed no one. The intake stage is never the test: it stays `new` while a
// person is assessed and moves on to interview.

/** The people with a current assessment on the job (`ranking` as `listRanking` or `listRankings` returns it). */
export const assessedPeople = (ranking: JobRanking | undefined): ReadonlySet<string> =>
  new Set(ranking?.status === 'ranked' ? ranking.rows.map((r) => r.candidateId) : []);

/** The applications of people not yet assessed: the Inbox's. */
export const stillToAssess = <T extends { personId: string }>(
  applications: readonly T[],
  assessed: ReadonlySet<string>,
) => applications.filter((a) => !assessed.has(a.personId));

/** Whether an application is in the Inbox: at an intake stage before assessment, and not assessed on the job. */
export const inInbox = ({ stage, personId }: { stage: Stage; personId: string }, assessed: ReadonlySet<string>) =>
  NOT_YET_ASSESSED.includes(stage) && !assessed.has(personId);
