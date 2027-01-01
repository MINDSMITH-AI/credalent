import type { CandidateRow } from './ranking.ts';
import { suggestion } from './simple.ts';

// AIV-P1-332: every candidate's real next step, one rule for the ranking and Candidates (from the stage, interview and
// pack AIV-P1-321 reads once). A step names what a person does next; it never acts by itself (AGENTS.md 1.5).

export type NextAction =
  /** In an undecided decision pack (AIV-P2-010): the pack is where the decision is recorded. */
  | { kind: 'openPack' }
  /** An interview under way or with its scorecard due (AIV-P2-007). */
  | { kind: 'openScorecard'; interviewId: string }
  /**
   * Chosen, or a round to schedule: "Schedule Round 1". `after` is the held interview the round still has to be planned
   * from (AIV-P1-799); without it the round is already on the Interviews page.
   */
  | { kind: 'schedule'; round: number; roundName: string | null; after?: string }
  /** A booked round: "Open Round 2". */
  | { kind: 'openRound'; interviewId: string; round: number; roundName: string | null }
  /** A held round with no decision yet: "Record Round 1 decision", in the decision pack. */
  | { kind: 'recordDecision'; round: number; roundName: string | null }
  /** Their answer to an evidence request waits to be reviewed (AIV-P1-783): before choosing them or asking again. */
  | { kind: 'reviewAnswers' }
  /** Assessed, the evidence thin or little of it verified: "Request evidence" (a gap to close, never a rejection). */
  | { kind: 'requestEvidence' }
  /** Assessed, strong enough to meet: "Choose for interview". */
  | { kind: 'invite' };

/**
 * The row's next step, or null when there is none for a person to take here: hired, not assessed yet (the Inbox's first pass),
 * withdrawn, saved for later, removed from the job, or not advanced after their round.
 */
export function nextAction(
  row: Pick<CandidateRow, 'stage' | 'score' | 'inPack' | 'interview' | 'noEvidence' | 'request' | 'hired'>,
): NextAction | null {
  const { stage, interview } = row;
  // SAFETY: mutation check: removed this line -> person-status.test.ts "every page reads the hire" failed ("schedule").
  if (row.hired) return null;
  if (stage === 'not_advanced' || stage === 'withdrawn' || stage === 'in_pool' || stage === 'removed') return null;
  if (row.inPack) return { kind: 'openPack' };
  if (interview?.status === 'in_progress' || interview?.status === 'scorecard_due')
    return { kind: 'openScorecard', interviewId: interview.id };
  if (interview?.status === 'to_schedule')
    return { kind: 'schedule', round: interview.round, roundName: interview.roundName };
  // A Round 1 scored before its time still reads "Open Round 1" on a Round 2 shortlist: Round 2 cannot be planned until
  // that time passes (`planNextRound` refuses it, AIV-P1-487), so "Schedule Round 2" would be a step that fails.
  if (interview?.status === 'scheduled')
    return { kind: 'openRound', interviewId: interview.id, round: interview.round, roundName: interview.roundName };
  // A Round 2 shortlist is a recorded decision: the next round is scheduled next.
  if (stage === 'round2_shortlist')
    return {
      kind: 'schedule',
      round: (interview?.round ?? 1) + 1,
      roundName: null,
      ...(interview && { after: interview.id }),
    };
  if (interview?.status === 'completed')
    return { kind: 'recordDecision', round: interview.round, roundName: interview.roundName };
  // Chosen for interview (AIV-P1-114), no round booked yet.
  if (stage === 'interview') return { kind: 'schedule', round: 1, roundName: null };
  // shortcut: no "reviewed" state exists, so this stays until they are chosen for interview; upgrade when one does.
  if (row.request === 'answered' && (row.score || row.noEvidence)) return { kind: 'reviewAnswers' };
  // Assessed with no evidence to score (AIV-P1-325): the gap to close is evidence, never a rejection.
  if (!row.score) return row.noEvidence ? { kind: 'requestEvidence' } : null;
  const s = suggestion(row.score);
  return s === 'interview' || s === 'maybe' ? { kind: 'invite' } : { kind: 'requestEvidence' };
}
