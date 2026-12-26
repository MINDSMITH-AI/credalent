import type { DeskJob, RubricState, WorkPattern } from '@credalent/jobs';
import type { InterviewCounts } from '@/features/job-header/domain/jobHeader.ts';
import type { ScoreFigures } from '@/features/ranking/domain/score.ts';

/** A Jobs list row as the page hands it to the browser: plain data, only what the card shows (AIV-P1-670). */
export type JobRow = Pick<DeskJob, 'id' | 'title' | 'team' | 'location' | 'stage' | 'rubric'> & {
  /** The job's applications from every source (intake's count): "CVs added". */
  imported: number;
  /** Candidates assessed on the approved rubric version; 0 before one is approved (AIV-P1-099). */
  assessed: number;
  /** Of those assessed, the people with a competency backed by evidence: "People with evidence" (`evidenceFound`, AIV-P1-326). */
  backed: number;
  /** The distinct people in any of the job's decision packs, decided ones too: "In decision packs" (AIV-P1-268); null for a viewer who may not read packs. */
  shortlisted: number | null;
  /** The viewer's interview counts (AIV-P1-711); null when the job has no interview (`interviewCountsOf`). */
  interviews: InterviewCounts | null;
  /** The agency client's name; null for the team's own job (AIV-P1-056). */
  client: string | null;
  workMode: WorkPattern | null;
  /**
   * The highest score among its assessed people, from My desk's job card, in the one notation (AIV-P1-328); null with
   * no one assessed; absent where My desk has no card for the job (a closed job, a paused workspace).
   */
  best?: ScoreFigures | null;
};

export const toJobRow = (
  job: DeskJob,
  facts: Pick<JobRow, 'imported' | 'assessed' | 'backed' | 'shortlisted' | 'interviews'>,
  client: string | null,
  best?: ScoreFigures | null,
): JobRow => ({
  id: job.id,
  title: job.title,
  team: job.team,
  location: job.location,
  stage: job.stage,
  rubric: job.rubric,
  ...facts,
  client,
  workMode: job.workPattern,
  ...(best !== undefined && { best }),
});

// `active` is the tab "Open": the key stays what bookmarks and the e2e specs already carry.
/** Jobs a page of the list shows. */
export const JOBS_PAGE = 10;

export const JOB_FILTERS = ['active', 'drafts', 'closed'] as const;
export type JobFilter = (typeof JOB_FILTERS)[number];

// The earlier tabs' values (AIV-P1-165, AIV-P1-283) still open the tab that holds those jobs.
const RETIRED_FILTERS: Record<string, JobFilter> = { rubricNotApproved: 'drafts' };

export const parseFilter = (value: string | null): JobFilter =>
  JOB_FILTERS.find((filter) => filter === value) ?? (value === null ? undefined : RETIRED_FILTERS[value]) ?? 'active';

// Every job is in exactly one tab (AIV-P1-670): Closed is stage `closed` (AIV-P1-206); a draft is an open job whose
// scoring guide is not approved yet; Open is the open jobs whose guide is.
type Tabbed = Pick<JobRow, 'stage' | 'rubric'>;
const open = (row: Tabbed) => row.stage !== 'closed';

const matches: Record<JobFilter, (row: Tabbed) => boolean> = {
  active: (row) => open(row) && row.rubric.approved,
  drafts: (row) => open(row) && !row.rubric.approved,
  closed: (row) => !open(row),
};

export const filterJobs = <T extends Tabbed>(rows: T[], filter: JobFilter) => rows.filter(matches[filter]);

/** Each tab's count of jobs. */
export const filterCounts = (rows: JobRow[]) =>
  Object.fromEntries(JOB_FILTERS.map((filter) => [filter, filterJobs(rows, filter).length])) as Record<
    JobFilter,
    number
  >;

/**
 * An approved version in force reads "Approved"; a returned one "Returned, needs changes"; any other, sent or not, "Draft,
 * needs approval" (AIV-P1-014, RoleNew artboard), and the next action column says whether it is with the hiring owner.
 */
export const rubricLabel = ({ approved, latest }: RubricState) =>
  approved ? 'approved' : latest === 'returned' ? latest : 'draft';

/** A job without an approved rubric opens on its rubric; with one, on its ranked candidates (docs/01-design/screens.md). */
export const jobHref = (row: Pick<JobRow, 'id' | 'rubric'>) =>
  `/app/jobs/${row.id}/${row.rubric.approved ? 'candidates' : 'rubric'}`;

export type JobStatus = 'open' | 'draft' | 'closed';
export const statusOf = (row: Pick<JobRow, 'stage' | 'rubric'>): JobStatus =>
  row.stage === 'closed' ? 'closed' : row.rubric.approved ? 'open' : 'draft';

/** The card's three figures; a draft has none yet, and a viewer without `pack.view` has no shortlist figure: "–", never 0 (AGENTS.md 1.7). */
export const funnelOf = (row: JobRow): [number, number, number | null] | null =>
  statusOf(row) === 'draft' ? null : [row.imported, row.assessed, row.shortlisted];

/**
 * "Awaiting review" (AIV-P1-711), basis: observed (AGENTS.md 1.7). People assessed on the approved guide who are on no
 * decision pack yet, so it counts attention still owed, not a verdict on anyone. Null (not yet
 * available, never 0) before a guide is approved and for a viewer who may not read shortlists.
 */
export const awaitingOf = (row: JobRow): number | null =>
  row.rubric.approved && row.shortlisted !== null ? Math.max(0, row.assessed - row.shortlisted) : null;

/**
 * The summary tabs of a job's Interviews tab the card's counts link to (`?tab=`). The values are the ones the shared
 * Interviews list reads (AIV-P1-713, PR #1803): to-schedule, upcoming, scorecards-due, completed.
 */
export const INTERVIEW_TABS = ['to-schedule', 'upcoming', 'scorecards-due'] as const;
export type InterviewTab = (typeof INTERVIEW_TABS)[number];
export const interviewsHref = (jobId: string, tab: InterviewTab) => `/app/jobs/${jobId}/interviews?tab=${tab}`;

/** With an approved guide a job with no interview counts 0; before one, "not yet available" (AGENTS.md 1.7). */
export const interviewCountsOf = (row: JobRow): InterviewCounts | null =>
  row.interviews ??
  (row.rubric.approved ? { toSchedule: 0, upcoming: 0, scorecardsDue: 0, scorecardsToFill: 0 } : null);

/** The card's one action: where the job's next step is done. A scorecard the viewer can fill in comes first, then people to schedule. */
export type CardAction = 'finish' | 'addCvs' | 'shortlist' | 'openScorecard' | 'schedule';
export const actionOf = (row: JobRow, canImport: boolean): CardAction => {
  const status = statusOf(row);
  if (status === 'draft') return 'finish';
  if (status === 'open' && row.interviews?.scorecardsToFill) return 'openScorecard';
  if (status === 'open' && canImport && row.interviews?.toSchedule) return 'schedule';
  return status === 'open' && row.imported === 0 && canImport ? 'addCvs' : 'shortlist';
};

/** The summary line, from facts already on the row: never a candidate's name, never an invented figure. */
export type Summary =
  | { kind: 'draft' | 'saved' | 'returned' | 'noCvs' | 'closed' }
  | { kind: 'notAssessed'; count: number }
  | { kind: 'top'; best: ScoreFigures };
export const summaryOf = (row: JobRow): Summary => {
  const status = statusOf(row);
  // No version saved yet, one returned by the hiring owner, or one saved and awaiting approval.
  if (status === 'draft') {
    const { latest } = row.rubric;
    return { kind: latest === null ? 'draft' : latest === 'returned' ? 'returned' : 'saved' };
  }
  if (row.best) return { kind: 'top', best: row.best };
  if (status === 'closed') return { kind: 'closed' };
  return row.imported === 0 ? { kind: 'noCvs' } : { kind: 'notAssessed', count: row.imported };
};
