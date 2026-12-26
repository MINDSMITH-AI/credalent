// What a candidate is told about an application (AIV-P3-012): the one mapping from the recruiter side's states. Scores,
// rank, pack membership, saved for later and recruiter notes have no word here, so they cannot reach the candidate.

/** Intake's stages and the interviews' statuses, named here so this module needs no package edge to them (ADR-009). */
export type RecruiterStage =
  | 'new'
  | 'first_pass_done'
  | 'assessing'
  | 'interview'
  | 'in_process'
  | 'in_pool'
  | 'withdrawn'
  | 'round2_shortlist'
  | 'not_advanced'
  | 'removed';
export type InterviewState = {
  round: number;
  status: 'to_schedule' | 'scheduled' | 'in_progress' | 'scorecard_due' | 'completed' | 'cancelled';
  /** The booked time; only the notifications read it (AIV-P2-193). */
  scheduledAt?: Date | null;
};

// No "Offer": the recruiter side records no offer yet, so there is no state to map to it.
export const CANDIDATE_STAGES = [
  'received',
  'evidence_reviewed',
  'evidence_requested',
  'interview_scheduled',
  'round_complete',
  'round_over',
  'not_taken_forward',
  'withdrawn',
] as const;
export type CandidateStage = (typeof CANDIDATE_STAGES)[number];

/**
 * Each recruiter stage before any interview the candidate knows of; total over intake's stages. Intake has no "assessment
 * finished" stage: "Evidence reviewed" starts when a person takes the application out of the Inbox.
 */
const BEFORE_INTERVIEWS = {
  new: 'received',
  first_pass_done: 'received',
  assessing: 'evidence_reviewed',
  interview: 'evidence_reviewed',
  in_process: 'evidence_reviewed',
  in_pool: 'evidence_reviewed',
  round2_shortlist: 'evidence_reviewed',
  not_advanced: 'not_taken_forward',
  // A recruiter took the application off the job (AIV-P1-465): true for every reason, and never "Withdrawn".
  removed: 'not_taken_forward',
  withdrawn: 'withdrawn',
} as const satisfies Record<RecruiterStage, CandidateStage>;

export const inProgress = (stage: CandidateStage) => stage !== 'not_taken_forward' && stage !== 'withdrawn';

/**
 * The stage in candidate words; `rounds` is how many the job's plan has. An interview with no time yet is not announced:
 * the recruiter tells the candidate first. `round_over` is a round after which nobody is being chosen for a next one:
 * it was the last, its decision is recorded, or the next is already planned. It never says what was decided
 * (AGENTS.md 1.5: the recruiter contacts them).
 */
// shortcut: intake records only Round 1's "advance" (`round2_shortlist`), so after a later round the page says the recruiter
// is deciding until the next interview is planned; read the pack's decision when intake gets a stage per round.
export function candidateStage(
  stage: RecruiterStage,
  interviews: readonly InterviewState[],
  rounds: number,
  requestWaiting: boolean,
): { stage: CandidateStage; round: number | null } {
  const base = BEFORE_INTERVIEWS[stage];
  if (!inProgress(base)) return { stage: base, round: null };
  const planned = interviews.filter((i) => i.status !== 'cancelled');
  const known = planned.filter((i) => i.status !== 'to_schedule');
  if (known.length > 0) {
    const round = Math.max(...known.map((i) => i.round));
    // A panel round is complete once none of its interviews is still to come.
    if (known.some((i) => i.round === round && i.status === 'scheduled'))
      return { stage: 'interview_scheduled', round };
    const over =
      round >= rounds || (stage === 'round2_shortlist' && round === 1) || planned.some((i) => i.round > round);
    return { stage: over ? 'round_over' : 'round_complete', round };
  }
  return { stage: requestWaiting ? 'evidence_requested' : base, round: null };
}
