import type { CalibrationSummary } from '@credalent/assessment';
import {
  applicationsNotice,
  type JobHeader,
  type NextDeadline,
  type RubricState,
  type Seniority,
  type WorkPattern,
  type JobFacts as StatedFacts,
} from '@credalent/jobs';
import type { InterviewStatus } from '@credalent/interviews';
import { scorecardDue } from '@/features/interviews/domain/interviews.ts';
import type { OwnerChange } from './hiringOwner.ts';

/**
 * The seven stages of a job, in order; each is a page under /app/jobs/[jobId] (AIV-P1-011, AIV-P1-100). Calibrate
 * (AIV-P2-071) is optional and never a gate: it is never done, current or the next step (`jobSteps`), and its step line
 * reads "Optional" or "N of 6 agreed" (`calibrationProgress`).
 */
export const JOB_PAGES = ['rubric', 'import', 'evidence', 'candidates', 'calibrate', 'interviews', 'pack'] as const;
export type JobPage = (typeof JOB_PAGES)[number];
/** The stages a job must pass through: every one but the optional Calibrate. */
const REQUIRED_PAGES = JOB_PAGES.filter((page) => page !== 'calibrate');

/**
 * The stage a route segment belongs to, so every job page has one: a pack's own page (`packs/[packId]`, AIV-P2-010) is
 * under Decision, an evidence request's preview (`requests/[requestId]`) under Evidence, and the job description, linked
 * from the rubric page (AIV-P1-100), under Scoring guide.
 */
const SEGMENT_STAGE = new Map<string | null, JobPage>([
  ['packs', 'pack'],
  ['requests', 'evidence'],
  ['description', 'rubric'],
  ['compare', 'candidates'],
  ['add-from-candidates', 'candidates'],
]);
export const parseJobPage = (segment: string | null): JobPage | null =>
  SEGMENT_STAGE.get(segment) ?? JOB_PAGES.find((page) => page === segment) ?? null;

/** The steps whose label carries a count ("Add CVs 11"). */
export const hasCount = (page: JobPage): page is 'import' | 'evidence' | 'candidates' | 'interviews' =>
  page === 'import' || page === 'evidence' || page === 'candidates' || page === 'interviews';

export const jobPageHref = (jobId: string, page: JobPage) => `/app/jobs/${jobId}/${page}`;

/**
 * "People with evidence" (AIV-P1-283, AIV-P1-326): the people a job's ranking lists, and of those the ones with a competency
 * proven at level 1 or above (claims alone count zero, AGENTS.md 1.6). One rule for the job header, Jobs and Value.
 */
export const evidenceFound = (rows: readonly { skills: readonly { proven: number }[] }[]) => ({
  assessed: rows.length,
  backed: rows.filter((r) => r.skills.some((s) => s.proven > 0)).length,
});

/**
 * Where a step stands (AIV-P1-279, AIV-P1-479): `current` is the one step the job is at ("Now"); `locked` cannot work
 * before the scoring guide is approved; `open` can be used before approval (Add CVs, Interviews); `inProgress` has people assessed but is not
 * the step the job is at (Evidence not fully backed, Ranking).
 */
export type StepState = 'done' | 'current' | 'notStarted' | 'locked' | 'open' | 'inProgress';

/** The job's facts its steps are derived from: counts and states only, never a candidate value (AIV-P1-279). */
export type JobFacts = {
  /** A scoring guide version is approved (by a recruiter, or the hiring owner it was sent to). */
  approved: boolean;
  /** The job's applications from every source, intake's count (AIV-P1-101). */
  imported: number;
  assessed: number;
  /** Of those assessed, the people with a competency proven at level 1 or above (`evidenceFound`). */
  backed: number;
  /**
   * The latest round the job's interviews are in: its number, its name from the plan (null for one planned before
   * plans existed), how many of its scorecards are submitted (interviews `completed`, AIV-P1-172) and whether all are.
   * Null with no interview.
   */
  round: { n: number; name: string | null; submitted: number; done: boolean } | null;
  /** The job has an undecided decision pack (AIV-P2-011): "Shortlist ready". */
  packReady: boolean;
  /** Every shared pack is decided, at least one is, and nobody past the Inbox has no final decision (`undecidedOn`). */
  decided: boolean;
};

/**
 * Decision is Done (AIV-P1-479) when a pack is decided and none still waits: a pack records its decisions for every
 * member at once, so a pack still `ready` means someone shared has none.
 */
export const allSharedDecided = (packs: readonly { status: string }[]) =>
  packs.some((p) => p.status === 'decided') && !packs.some((p) => p.status === 'ready');

/**
 * A job's interview counts for the viewer (AIV-P1-711): people still to schedule, booked interviews to come, and the
 * scorecards due (`scorecardDue`, the rule of the sidebar and Interviews). `scorecardsToFill` is the due ones the viewer
 * can fill in: theirs, or any for an admin (the interviews module's `holdsScorecard`).
 */
export type InterviewCounts = { toSchedule: number; upcoming: number; scorecardsDue: number; scorecardsToFill: number };

/** A job's facts as read (`loadJobFacts`). `interviews` is null for a job with no interview, so no count is invented. */
export type ReadFacts = Omit<JobFacts, 'approved'> & { interviews: InterviewCounts | null };

export function interviewCounts(
  interviews: readonly { status: InterviewStatus; interviewerUserId: string; scheduledAt: Date | null }[],
  viewerId: string,
  viewerIsAdmin: boolean,
): InterviewCounts | null {
  if (!interviews.length) return null;
  const count = (keep: (i: (typeof interviews)[number]) => boolean) => interviews.filter(keep).length;
  return {
    toSchedule: count((i) => i.status === 'to_schedule'),
    upcoming: count((i) => i.status === 'scheduled'),
    scorecardsDue: count((i) => scorecardDue(i, viewerId)),
    scorecardsToFill: count((i) => scorecardDue(i, viewerId) && (viewerIsAdmin || i.interviewerUserId === viewerId)),
  };
}

/** The stages that cannot work before the scoring guide is approved; the others are open before approval. */
export const LOCKED_BEFORE_APPROVAL: readonly JobPage[] = ['evidence', 'candidates', 'calibrate', 'pack'];

/**
 * Each step's state from the job's facts (AIV-P1-279, AIV-P1-479). Before approval the scoring guide is Now, Add CVs and
 * Interviews are open and the rest locked. After it, a step is Done only when its work is: Evidence when every assessed
 * person has a backed competency, Interviews when the round's scorecards are in, Decision when decisions are recorded.
 * Ranking is a view and never Done (its label carries the count). At most one step is Now: the first required step not
 * complete, where Ranking is complete once people are chosen for interview or a pack waits, and Evidence with it (the
 * recruiter moved on); with the decision recorded and nothing in the way, none (a finished job).
 * shortcut: Evidence counts backed evidence only; an answered or closed evidence request does not complete it yet, add
 * the job's request counts to `JobFacts` if recruiters close requests instead of backing the evidence.
 */
export function jobSteps(f: JobFacts): Record<JobPage, StepState> {
  if (!f.approved)
    return Object.fromEntries(
      JOB_PAGES.map((page) => [
        page,
        page === 'rubric' ? 'current' : LOCKED_BEFORE_APPROVAL.includes(page) ? 'locked' : 'open',
      ]),
    ) as Record<JobPage, StepState>;
  const done: Record<JobPage, boolean> = {
    rubric: true,
    import: f.imported > 0,
    evidence: f.assessed > 0 && f.backed >= f.assessed,
    candidates: false,
    calibrate: false,
    interviews: f.round?.done === true,
    pack: f.decided,
  };
  // Past Ranking and Evidence once people are chosen for interview or a shortlist is waiting: the recruiter moved on.
  const moved = f.round !== null || f.packReady;
  const passed = {
    ...done,
    evidence: done.evidence || moved,
    candidates: moved,
    interviews: done.interviews || (f.round === null && f.packReady),
  };
  const finished = f.decided && f.round?.done !== false;
  const now = finished ? null : REQUIRED_PAGES.find((page) => !passed[page]);
  return Object.fromEntries(
    JOB_PAGES.map((page) => [
      page,
      done[page]
        ? 'done'
        : page === now
          ? 'current'
          : (f.assessed > 0 && (page === 'evidence' || page === 'candidates')) || (page === 'pack' && f.packReady)
            ? 'inProgress'
            : 'notStarted',
    ]),
  ) as Record<JobPage, StepState>;
}

/**
 * The job's Now step, for the Jobs list's stage (AIV-P1-283); null when none is. Only one step is ever Now: with a round
 * under way and a pack waiting, Interviews is.
 */
export const currentStep = (f: JobFacts): JobPage | null => {
  const steps = jobSteps(f);
  return JOB_PAGES.find((page) => steps[page] === 'current') ?? null;
};

/**
 * The latest round of a job's interviews (`listInterviews` leaves cancelled ones out) and its submitted scorecards:
 * `JobFacts.round` (AIV-P1-279). `done` when every person's own latest round has all its scorecards in, so someone still
 * waiting for Round 1 keeps the step open (AIV-P1-785); an earlier scorecard of someone already further does not.
 */
export function latestRound(
  interviews: readonly { applicationId: string; round: number; roundName: string | null; status: string }[],
): JobFacts['round'] {
  const n = Math.max(0, ...interviews.map((i) => i.round));
  const inRound = interviews.filter((i) => i.round === n);
  const first = inRound[0];
  if (!first) return null;
  const submitted = inRound.filter((i) => i.status === 'completed').length;
  const waits = interviews.some(
    (i) =>
      i.status !== 'completed' && !interviews.some((o) => o.applicationId === i.applicationId && o.round > i.round),
  );
  return { n, name: first.roundName, submitted, done: !waits };
}

/**
 * Calibrate's step line (AIV-P2-071): the member's own "N of 6 agreed" once they recorded a view, otherwise null
 * ("Optional"). Counts only, never a name or a reason.
 */
export const calibrationProgress = (summary: CalibrationSummary, userId: string): CalibrationProgress | null => {
  if (summary.status !== 'started') return null;
  const mine = summary.people.find((p) => p.userId === userId);
  return mine && mine.recorded > 0 ? { agreed: mine.agreed, of: summary.candidateIds.length } : null;
};
export type CalibrationProgress = { agreed: number; of: number };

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
  /** On-site, hybrid or remote (AIV-P1-775); null when not stated. */
  workPattern: WorkPattern | null;
  /** Set from "Edit job details" (AIV-P2-018); null when none is set. */
  nextDeadline: NextDeadline | null;
  /** When public applications open and close (AIV-P3-017), for "Edit job details"; null is no limit. */
  applicationsOpenOn: string | null;
  applicationsCloseOn: string | null;
  /** The seniority it is for (AIV-P1-556), for "Edit job details"; null is not set. */
  seniority: Seniority | null;
  /** The other details the description stated (AIV-P1-687), for "Edit job details". */
  facts: StatedFacts | null;
  /** "Applications open 14 December 2026", "… close …" or "Applications closed"; null with nothing to say. */
  applications: ReturnType<typeof applicationsNotice>;
  /** Listed on Credalent jobs: the edit form says candidates see a change. */
  published: boolean;
  /** A recruiter hid it from the Jobs page (AIV-P1-668); its link still works. */
  hidden: boolean;
  hiringOwner: string | null;
  /** The agency client the job is for; null in-house, and for a reader who may not list clients (AIV-P1-165). */
  client: string | null;
  assessed: number;
  /** The job is closed (AIV-P1-206): the header says so and offers "Reopen job". */
  closed: boolean;
  /** The admin's hiring-owner picker; null for every other role (AIV-P1-097). */
  ownerChange: OwnerChange | null;
  rubric: RubricState;
  /** Calibrate's "N of 6 agreed" for the viewer; null reads "Optional" (AIV-P2-071). */
  calibration: CalibrationProgress | null;
  /**
   * One line per step (AIV-P1-255). `count` is the step's detail ("Add CVs 11"; 0 draws the name alone). `state` is
   * `jobSteps`'s (AIV-P1-279). `round`: the Interviews step's detail is the job's latest round ("Interviews Round 1").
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
  calibration: CalibrationProgress | null,
  now: Date,
): JobHeaderView {
  const f: JobFacts = { ...facts, approved: approved !== null };
  const states = jobSteps(f);
  // The steps that show a count. People assessed before the scoring guide
  // lost its approval are not counted.
  const counts: Partial<Record<JobPage, number>> = {
    import: f.imported,
    evidence: f.approved ? f.assessed : 0,
    // Ranking is a view: its count is the people ranked, never a Done (AIV-P1-479).
    candidates: f.approved ? f.assessed : 0,
    interviews: f.round?.submitted ?? 0,
  };
  return {
    jobId: job.id,
    title: job.title,
    description: job.description,
    team: job.team,
    location: job.location,
    workPattern: job.workPattern,
    nextDeadline: job.nextDeadline,
    applicationsOpenOn: job.applicationsOpenOn,
    applicationsCloseOn: job.applicationsCloseOn,
    seniority: job.seniority,
    facts: job.facts ?? null,
    applications: applicationsNotice(job, now),
    published: job.published,
    hidden: job.hiddenFromCandidates,
    hiringOwner,
    client,
    assessed: f.assessed,
    closed: job.stage === 'closed',
    ownerChange,
    rubric: { approved: f.approved, latest: latest?.status ?? null },
    calibration,
    // shortcut: Calibrate leaves the step bar (owner, 19 Dec 2026): "Calibrate with AI" is on Ranking now. The page and its
    // route stay; bring the step back here if the manual cards return to the flow.
    stages: REQUIRED_PAGES.map((page) => ({
      page,
      count: counts[page] ?? 0,
      state: states[page],
      round: page === 'interviews' && f.round ? { n: f.round.n, name: f.round.name } : null,
    })),
  };
}
