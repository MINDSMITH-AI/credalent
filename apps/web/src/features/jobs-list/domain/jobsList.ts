import type { DeskJob, RubricState } from '@credalent/jobs';
import type { NextStep } from '@/features/desk/domain/desk.ts';
import { currentStep, type JobPage, type ReadFacts } from '@/features/job-header/domain/jobHeader.ts';
import type { ScoreFigures } from '@/features/ranking/domain/score.ts';

/** Where a job stands and what waits on the member (AIV-P1-283): the same facts and step as the job header's. */
export type JobProgress = {
  /** The job's applications from every source (intake's count): the pipeline's "Applied". */
  imported: number;
  /** Candidates assessed on the approved rubric version; 0 before one is approved (AIV-P1-099). */
  assessed: number;
  /** Of those, the candidates with at least one competency backed by evidence: "Evidence found". */
  backed: number;
  /** The job header's current step (`currentStep`); null once every step it can take is done. */
  step: JobPage | null;
  /** The job's latest interview round, which names the Interviews step ("Round 1"); null with no interview. */
  round: { n: number; name: string | null } | null;
  /** The items My desk lists for this job as waiting on the member (`needsYouFor`). */
  needsYou: number;
};

/** A Jobs list row as the page hands it to the browser: plain data, only what the table shows. */
export type JobRow = Pick<DeskJob, 'id' | 'title' | 'team' | 'location' | 'stage' | 'rubric' | 'nextAction'> &
  JobProgress & {
    hiringOwner: string | null;
    /** The agency client's name; null for the team's own job (AIV-P1-056). */
    client: string | null;
    /** That client's opaque id, which the filter and its URL use; null with `client`. */
    clientId: string | null;
    /**
     * An approved job's next action, from My desk's one rule (`nextAction`), so the two pages name the same action and the
     * same count of people (AIV-P1-321); null before approval, when the scoring guide's step is the action.
     */
    next?: NextStep | null;
    /**
     * The highest score among its assessed people, from My desk's job card, in the one notation (AIV-P1-328); null with
     * no one assessed; absent where My desk has no card for the job (a closed job, a paused workspace).
     */
    best?: ScoreFigures | null;
  };

/** A job's progress from the facts the job header reads (`loadJobFacts`), so the two never disagree (AIV-P1-283). */
export const jobProgress = (approved: boolean, facts: ReadFacts, needsYou: number): JobProgress => ({
  imported: facts.imported,
  assessed: facts.assessed,
  backed: facts.backed,
  step: currentStep({ ...facts, approved }),
  round: facts.round && { n: facts.round.n, name: facts.round.name },
  needsYou,
});

export const toJobRow = (
  job: DeskJob,
  progress: JobProgress,
  hiringOwner: string | null,
  client: string | null,
  next: NextStep | null = null,
  best?: ScoreFigures | null,
): JobRow => ({
  id: job.id,
  title: job.title,
  team: job.team,
  location: job.location,
  stage: job.stage,
  rubric: job.rubric,
  ...progress,
  nextAction: job.nextAction,
  hiringOwner,
  client,
  clientId: client === null ? null : job.clientId,
  next: job.rubric.approved && job.stage !== 'closed' ? next : null,
  ...(best !== undefined && { best }),
});

export const JOB_FILTERS = ['active', 'drafts', 'closed'] as const;
export type JobFilter = (typeof JOB_FILTERS)[number];

// The earlier tabs' values (AIV-P1-165, AIV-P1-283) still open the tab that holds those jobs.
const RETIRED_FILTERS: Record<string, JobFilter> = { rubricNotApproved: 'drafts' };

export const parseFilter = (value: string | null): JobFilter =>
  JOB_FILTERS.find((filter) => filter === value) ?? (value === null ? undefined : RETIRED_FILTERS[value]) ?? 'active';

// A closed job is listed only under "Closed" (AIV-P1-206); its pages stay readable. A draft is an open job whose scoring
// guide is not approved yet; Active is the open jobs whose guide is.
const open = (row: JobRow) => row.stage !== 'closed';

const matches: Record<JobFilter, (row: JobRow) => boolean> = {
  active: (row) => open(row) && row.rubric.approved,
  drafts: (row) => open(row) && !row.rubric.approved,
  closed: (row) => !open(row),
};

export const filterJobs = (rows: JobRow[], filter: JobFilter) => rows.filter(matches[filter]);

/** A client the agency's filter offers. The id is what the URL carries, never the name (AIV-P1-165). */
export type ClientOption = { id: string; name: string };

/** The `?client=` value when it is one of the workspace's clients, else '' (every job). */
export const parseClient = (value: string | null, clients: readonly ClientOption[] | null) =>
  clients?.find((client) => client.id === value)?.id ?? '';

/** The agency's client filter, by client id; '' is every job. */
export const filterByClient = (rows: JobRow[], clientId: string) =>
  clientId ? rows.filter((row) => row.clientId === clientId) : rows;

/**
 * The row's one button for an admin or recruiter (AIV-P1-165): where the job's next action is done. A rubric to approve
 * opens the rubric; an approved job with nothing else known to do takes CVs. Null: the next action is read, not done here,
 * and a closed job is only reopened, from its header (AIV-P1-478).
 */
export const rowButton = (
  row: Pick<JobRow, 'rubric' | 'nextAction'> & Partial<Pick<JobRow, 'next' | 'stage'>>,
): 'rubric' | 'import' | 'reopen' | null =>
  row.stage === 'closed'
    ? 'reopen'
    : row.nextAction?.kind === 'approve_rubric'
      ? 'rubric'
      : row.next
        ? row.next.kind === 'addCvs'
          ? 'import'
          : null
        : row.nextAction === null && row.rubric.approved
          ? 'import'
          : null;

/** Each tab's count of jobs. */
export const filterCounts = (rows: JobRow[]) =>
  Object.fromEntries(JOB_FILTERS.map((filter) => [filter, filterJobs(rows, filter).length])) as Record<
    JobFilter,
    number
  >;

/** The header line's figures (AIV-P1-527): every job, the jobs with something waiting on the member, and those items. */
export const actionTotals = (rows: Pick<JobRow, 'needsYou'>[]) => {
  const waiting = rows.filter((row) => row.needsYou > 0);
  return { all: rows.length, jobs: waiting.length, things: waiting.reduce((sum, row) => sum + row.needsYou, 0) };
};

/**
 * An approved version in force reads "Approved"; a returned one "Returned, needs changes"; any other, sent or not, "Draft,
 * needs approval" (AIV-P1-014, RoleNew artboard), and the next action column says whether it is with the hiring owner.
 */
export const rubricLabel = ({ approved, latest }: RubricState) =>
  approved ? 'approved' : latest === 'returned' ? latest : 'draft';

/** A job without an approved rubric opens on its rubric; with one, on its ranked candidates (docs/01-design/screens.md). */
export const jobHref = (row: Pick<JobRow, 'id' | 'rubric'>) =>
  `/app/jobs/${row.id}/${row.rubric.approved ? 'candidates' : 'rubric'}`;

export type Pace = 'rubricFirst' | 'needsYou' | 'justOpened' | 'onPace';

/**
 * The card's pace chip, from facts the page already holds (not elapsed time): a scoring guide still to approve, items
 * waiting on the member (My desk's count), a job with no application yet, else on pace.
 */
export const paceOf = (row: Pick<JobRow, 'rubric' | 'needsYou' | 'imported'>): Pace =>
  !row.rubric.approved ? 'rubricFirst' : row.needsYou > 0 ? 'needsYou' : row.imported === 0 ? 'justOpened' : 'onPace';

/** The share of assessed people with a competency backed by evidence, in whole percent; null before there is anyone (AGENTS.md 1.6, 1.7). */
export const backedPercent = (row: Pick<JobRow, 'rubric' | 'assessed' | 'backed'>) =>
  row.rubric.approved && row.assessed > 0 ? Math.round((row.backed / row.assessed) * 100) : null;

/** Which pipeline stage is current: the job header's step, as one of the card's four stages. */
export const pipelineCurrent = (step: JobRow['step']) =>
  step === null
    ? undefined
    : ({ rubric: 0, import: 0, evidence: 1, candidates: 1, calibrate: 1, interviews: 2, pack: 3 } as const)[step];
