import type { JobHeader, NextDeadline, RubricState } from '@credalent/jobs';
import type { OwnerChange } from './hiringOwner.ts';

/**
 * The six stages of a job, in order; each is a page under /app/jobs/[jobId] (AIV-P1-011, AIV-P1-100). Calibrate
 * (AIV-P2-071) joins between Ranking and Interviews when built; until then it has no step and its URL is a 404
 * (AIV-P1-330). Its assistant context and i18n keys stay for that ticket.
 */
export const JOB_PAGES = ['rubric', 'import', 'evidence', 'candidates', 'interviews', 'pack'] as const;
export type JobPage = (typeof JOB_PAGES)[number];

/**
 * The stage a route segment belongs to, so every job page has one: a pack's own page (`packs/[packId]`, AIV-P2-010) is
 * under Decision, an evidence request's preview (`requests/[requestId]`) under Evidence, and the job description, linked
 * from the rubric page (AIV-P1-100), under Scoring guide.
 */
const SEGMENT_STAGE = new Map<string | null, JobPage>([
  ['packs', 'pack'],
  ['requests', 'evidence'],
  ['description', 'rubric'],
]);
export const parseJobPage = (segment: string | null): JobPage | null =>
  SEGMENT_STAGE.get(segment) ?? JOB_PAGES.find((page) => page === segment) ?? null;

/** The steps whose label carries a count ("Add CVs · 11"). */
export const hasCount = (page: JobPage): page is 'import' | 'evidence' | 'interviews' =>
  page === 'import' || page === 'evidence' || page === 'interviews';

export const jobPageHref = (jobId: string, page: JobPage) => `/app/jobs/${jobId}/${page}`;

/**
 * "Evidence found" (AIV-P1-283, AIV-P1-326): the people a job's ranking lists, and of those the ones with a competency
 * proven at level 1 or above (claims alone count zero, AGENTS.md 1.6). One rule for the job header, Jobs and Value.
 */
export const evidenceFound = (rows: readonly { skills: readonly { proven: number }[] }[]) => ({
  assessed: rows.length,
  backed: rows.filter((r) => r.skills.some((s) => s.proven > 0)).length,
});

/**
 * On the rubric page of an approved rubric with nothing newer open, "Add CVs" is the one next step, so the page's one
 * primary button (AIV-P1-165).
 * shortcut: it stays primary beside "Save draft" while that rubric is edited, since edit mode lives in the page and not
 * the header; lift edit mode up if two primaries there confuse a pilot recruiter.
 */
export const addCvsIsNext = (rubric: RubricState, current: JobPage | null) =>
  current === 'rubric' && rubric.approved && rubric.latest === 'approved';

/** Where a step stands (AIV-P1-279). */
export type StepState = 'done' | 'current' | 'notStarted';

/** The job's facts its steps are derived from: counts and states only, never a candidate value (AIV-P1-279). */
export type JobFacts = {
  /** A scoring guide version is approved (by a recruiter, or the hiring owner it was sent to). */
  approved: boolean;
  /** The job's applications from every source, intake's count (AIV-P1-101). */
  imported: number;
  assessed: number;
  /**
   * The latest round the job's interviews are in: its number, its name from the plan (null for one planned before
   * plans existed), how many of its scorecards are submitted (interviews `completed`, AIV-P1-172) and whether all are.
   * Null with no interview.
   */
  round: { n: number; name: string | null; submitted: number; done: boolean } | null;
  /** The job has an undecided decision pack (AIV-P2-011): "Shortlist ready". */
  packReady: boolean;
  /** Decisions are recorded on a pack of the job. A decided pack stays decided, so Decision never goes back. */
  decided: boolean;
};

/** A job's facts as read (`loadJobFacts`), with "Evidence found": the assessed candidates with a backed competency. */
export type ReadFacts = Omit<JobFacts, 'approved'> & { backed: number };

/**
 * Each step's state from the job's facts (AIV-P1-279). A step is done once its fact holds. A
 * step under way (a round with scorecards to come, a pack waiting for decisions) is current; with none under way, the
 * step after the furthest one done is, and before approval the scoring guide. A step skipped on the way (no interview
 * before a decided pack) stays Not started. Decision never goes back once a pack is decided; a newly planned round
 * makes Interviews current again, as the job moved on to it.
 */
export function jobSteps(f: JobFacts): Record<JobPage, StepState> {
  const done: Record<JobPage, boolean> = {
    rubric: f.approved,
    import: f.imported > 0,
    // People can be added before approval; nothing is assessed or ranked until then.
    evidence: f.approved && f.assessed > 0,
    candidates: f.approved && f.assessed > 0,
    interviews: f.round?.done === true,
    pack: f.decided,
  };
  // A round with scorecards to come, or a pack waiting for decisions.
  const underWay = (page: JobPage) =>
    !done[page] && ((page === 'interviews' && f.round !== null) || (page === 'pack' && f.packReady));
  const anyUnderWay = JOB_PAGES.some(underWay);
  const furthest = Math.max(-1, ...JOB_PAGES.map((page, i) => (done[page] || underWay(page) ? i : -1)));
  const next = f.approved ? JOB_PAGES.find((page, i) => i > furthest) : 'rubric';
  const state = (page: JobPage): StepState => {
    if (done[page]) return 'done';
    return underWay(page) || (!anyUnderWay && page === next) ? 'current' : 'notStarted';
  };
  return Object.fromEntries(JOB_PAGES.map((page) => [page, state(page)])) as Record<JobPage, StepState>;
}

/**
 * The job's current step, for the Jobs list's stage (AIV-P1-283); null when no step is current. With a round under way
 * and a pack waiting both current, the first (Interviews) names the stage.
 */
export const currentStep = (f: JobFacts): JobPage | null => {
  const steps = jobSteps(f);
  return JOB_PAGES.find((page) => steps[page] === 'current') ?? null;
};

/**
 * The latest round of a job's interviews (`listInterviews` leaves cancelled ones out), its submitted scorecards and
 * whether all are in: `JobFacts.round` (AIV-P1-279).
 * shortcut: judges the latest round only, so an earlier round's scorecard still out does not hold it up; count every
 * round if recruiters plan Round 2 before Round 1's scorecards are in.
 */
export function latestRound(
  interviews: readonly { round: number; roundName: string | null; status: string }[],
): JobFacts['round'] {
  const n = Math.max(0, ...interviews.map((i) => i.round));
  const inRound = interviews.filter((i) => i.round === n);
  const first = inRound[0];
  if (!first) return null;
  const submitted = inRound.filter((i) => i.status === 'completed').length;
  return { n, name: first.roundName, submitted, done: submitted === inRound.length };
}

/**
 * The open invitation for the job's hiring owner while it has none (AIV-P1-280), for admins and recruiters: the name
 * typed, or the email; `copyAgain` when its link was the inviter's to send (email off), so "Copy the link again" shows.
 */
export type InvitedOwner = { invitationId: string; name: string; copyAgain: boolean };

/** The header as the layout hands it to the browser: plain data, only what it shows. */
export type JobHeaderView = {
  jobId: string;
  title: string;
  /**
   * For "Edit job details" (AIV-P1-207), prefilled with the job's fields.
   * shortcut: sent on every job page and to every role; load it with the form if descriptions grow large.
   */
  description: string;
  team: string | null;
  location: string | null;
  /** Set from "Edit job details" (AIV-P2-018); null when none is set. */
  nextDeadline: NextDeadline | null;
  /** Listed on Credalent jobs: the edit form says candidates see a change. */
  published: boolean;
  hiringOwner: string | null;
  /** The agency client the job is for; null in-house, and for a reader who may not list clients (AIV-P1-165). */
  client: string | null;
  assessed: number;
  /** The job is closed (AIV-P1-206): the header says so and offers "Reopen job". */
  closed: boolean;
  /** The admin's hiring-owner picker; null for every other role (AIV-P1-097). */
  ownerChange: OwnerChange | null;
  rubric: RubricState;
  /**
   * One line per step (AIV-P1-255). `count` is the step's detail ("Add CVs · 11"; 0 draws the name alone). `state` is
   * `jobSteps`'s (AIV-P1-279). `round`: the Interviews step's detail is the job's latest round ("Interviews · Round 1").
   */
  stages: {
    page: JobPage;
    count: number;
    state: StepState;
    round: { n: number; name: string | null } | null;
  }[];
};

export function jobHeaderView(
  { job, approved, latest }: JobHeader,
  hiringOwner: string | null,
  ownerChange: OwnerChange | null,
  client: string | null,
  facts: Omit<JobFacts, 'approved'>,
): JobHeaderView {
  const f: JobFacts = { ...facts, approved: approved !== null };
  const states = jobSteps(f);
  // The steps that show a count. People assessed before the scoring guide
  // lost its approval are not counted.
  const counts: Partial<Record<JobPage, number>> = {
    import: f.imported,
    evidence: f.approved ? f.assessed : 0,
    interviews: f.round?.submitted ?? 0,
  };
  return {
    jobId: job.id,
    title: job.title,
    description: job.description,
    team: job.team,
    location: job.location,
    nextDeadline: job.nextDeadline,
    published: job.published,
    hiringOwner,
    client,
    assessed: f.assessed,
    closed: job.stage === 'closed',
    ownerChange,
    rubric: { approved: f.approved, latest: latest?.status ?? null },
    stages: JOB_PAGES.map((page) => ({
      page,
      count: counts[page] ?? 0,
      state: states[page],
      round: page === 'interviews' && f.round ? { n: f.round.n, name: f.round.name } : null,
    })),
  };
}
