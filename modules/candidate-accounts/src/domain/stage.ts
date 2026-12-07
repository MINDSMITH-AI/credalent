// What a candidate is told about an application (AIV-P3-012): the one mapping from the recruiter side's states. Scores,
// rank, pack membership, the talent pool and recruiter notes have no word here, so they cannot reach the candidate.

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
  | 'not_advanced';
export type InterviewState = {
  round: number;
  status: 'to_schedule' | 'scheduled' | 'in_progress' | 'scorecard_due' | 'completed' | 'cancelled';
};

// No "Offer": the recruiter side records no offer yet, so there is no state to map to it.
export const CANDIDATE_STAGES = [
  'received',
  'evidence_reviewed',
  'evidence_requested',
  'interview_scheduled',
  'round_complete',
  'round_decided',
  'not_taken_forward',
  'withdrawn',
] as const;
export type CandidateStage = (typeof CANDIDATE_STAGES)[number];

/** Each recruiter stage before any interview the candidate knows of; total over intake's stages. */
const BEFORE_INTERVIEWS = {
  new: 'received',
  first_pass_done: 'received',
  assessing: 'evidence_reviewed',
  interview: 'evidence_reviewed',
  in_process: 'evidence_reviewed',
  in_pool: 'evidence_reviewed',
  round2_shortlist: 'evidence_reviewed',
  not_advanced: 'not_taken_forward',
  withdrawn: 'withdrawn',
} as const satisfies Record<RecruiterStage, CandidateStage>;

export const inProgress = (stage: CandidateStage) => stage !== 'not_taken_forward' && stage !== 'withdrawn';

/**
 * The stage in candidate words. An interview with no time yet is not announced: the recruiter tells the candidate first.
 * `round_decided` is a round whose decision is recorded, so the page no longer says the recruiter is deciding; it does
 * not say what was decided (AGENTS.md 1.5: the recruiter contacts them).
 */
export function candidateStage(
  stage: RecruiterStage,
  interviews: readonly InterviewState[],
  requestWaiting: boolean,
): { stage: CandidateStage; round: number | null } {
  const base = BEFORE_INTERVIEWS[stage];
  if (!inProgress(base)) return { stage: base, round: null };
  const known = interviews.filter((i) => i.status !== 'cancelled' && i.status !== 'to_schedule');
  if (known.length > 0) {
    const round = Math.max(...known.map((i) => i.round));
    // A panel round is complete once every interview of it was held; one whose time passed was held (`scorecard_due`).
    const held = known.every((i) => i.round < round || i.status === 'completed' || i.status === 'scorecard_due');
    if (!held) return { stage: 'interview_scheduled', round };
    return { stage: stage === 'round2_shortlist' && round === 1 ? 'round_decided' : 'round_complete', round };
  }
  return { stage: requestWaiting ? 'evidence_requested' : base, round: null };
}
