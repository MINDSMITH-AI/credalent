import { chosenOrDecided, type Stage } from '@credalent/intake';
import type { RequestState } from '@credalent/evidence';
import type { InterviewStatus } from '@credalent/interviews';
import type { NextRoundOffer } from '@/features/interviews/domain/interviews.ts';
import { profileHref } from './profile.ts';

// AIV-P1-165 §11 and §12: what a recruiter does next from one candidate's profile. Pure. The rows are the job's
// ranking as its page lists it, so "Previous" and "Next" walk the same order.

/** The part of a ranking row the profile's actions read. */
export type RankedRow = {
  personId: string;
  stage: Stage;
  /** Null until the candidate is assessed. */
  score: object | null;
  inPack?: true;
  interview?: { id: string; status: InterviewStatus; scored?: true };
};

/**
 * What the summary offers (AIV-P1-264, board S.4): "Choose for interview" (the choose preview) until the candidate is
 * chosen or decided on, and "Add to shortlist" (the add-to-pack preview) for an assessed candidate in no pack and not
 * decided on. Each only for a member who may take it; nothing for a candidate the ranking does not list.
 */
export function offers(
  row: Pick<RankedRow, 'stage' | 'score' | 'inPack'> | undefined,
  may: { choose: boolean; pack: boolean },
) {
  // A removed application (AIV-P1-465) is restored to the job first: the server refuses both meanwhile.
  if (!row || row.stage === 'removed') return { invite: false, shortlist: false };
  // The hiring owner's decision stands: neither chosen again nor added again.
  const decided = chosenOrDecided(row.stage) && row.stage !== 'interview';
  return {
    invite: may.choose && !chosenOrDecided(row.stage),
    // A pack holds each member's assessment, so an unassessed candidate has nothing to add yet.
    shortlist: may.pack && Boolean(row.score) && !row.inPack && !decided,
  };
}

/** The profiles before and after this candidate's in the ranking's order; null at either end, or when not listed. */
export function neighbours(rows: readonly Pick<RankedRow, 'personId'>[], candidateId: string, jobId: string) {
  const at = rows.findIndex((row) => row.personId === candidateId);
  const href = (row: Pick<RankedRow, 'personId'> | undefined) => (row ? profileHref(row.personId, jobId) : null);
  return { previous: at > 0 ? href(rows[at - 1]) : null, next: at >= 0 ? href(rows[at + 1]) : null };
}

/**
 * The candidate's open interview, as the profile offers it: "Start interview" before it has started, "Open scorecard"
 * once it has. Null with no open interview.
 */
export function interviewAction(row: Pick<RankedRow, 'interview'> | undefined) {
  const interview = row?.interview;
  if (!interview) return null;
  // Scored before its time (AIV-P1-487): it has not been held, but its scorecard is what there is to open.
  if (interview.scored) return { kind: 'open' as const, interviewId: interview.id };
  if (interview.status === 'to_schedule' || interview.status === 'scheduled')
    return { kind: 'start' as const, interviewId: interview.id };
  if (interview.status === 'in_progress' || interview.status === 'scorecard_due')
    return { kind: 'open' as const, interviewId: interview.id };
  return null;
}

/** What the profile's header offers, as the page hands it to the browser. */
export type ProfileActions = {
  /**
   * Held, not assessed yet (AIV-P2-164): "Assess fully", then the one primary button, which opens its preview; absent
   * or null otherwise. The server decides who gets it (AIV-P2-161).
   */
  assess?: (() => void) | null;
  /** "Choose for interview", the primary button unless another leads, which opens the choose preview; null when not offered. */
  invite: (() => void) | null;
  /** "Add to shortlist", which opens the add-to-pack preview; null when not offered. */
  shortlist: (() => void) | null;
  /** "Start interview" (a button: it marks the interview started) or "Open scorecard" (a link). */
  interview: { kind: 'start'; pending: boolean; onStart: () => void } | { kind: 'open'; href: string } | null;
  /** "Plan Round 2" after a recommended round (AIV-P1-784): it leads, and the summary says why; absent when not offered. */
  nextRound?: NextRoundOffer | null;
  /** "Request evidence" (AIV-P1-038), for admins and recruiters; it opens the request's preview, which sends nothing. */
  requestEvidence: (() => void) | null;
  /** My desk's "Step in": the button takes focus on arrival; opening it stays the person's step. */
  focusRequestEvidence?: boolean;
  /**
   * When the candidate's request for the job was sent, while it waits for her (AIV-P1-466): At a glance says so, and
   * "Request evidence" is not the primary button. ISO; absent or null with none waiting.
   */
  requestedAt?: string | null;
  /**
   * The open request's status chip state (AIV-P2-163): At a glance says an answer waits to be reviewed, or that the
   * email was not delivered (AIV-P2-165). Absent or null with no open request, and for a read-only viewer (nothing for them to do).
   */
  requestState?: RequestState | null;
  /** Why the open request's email is `notDelivered`; a failure other than a bounce may still have arrived. */
  requestFailure?: 'failed' | 'bounced' | null;
  /** Per competency nothing backs (AIV-P1-455): its request preview, asking for that competency; absent when not offered. */
  requestCompetency?: ((competencyId: string) => void) | null;
  /** Per required skill with a gap, not asked yet (AIV-P1-564): its request preview. */
  requestSkill?: ((skillId: string) => void) | null;
  /** Beside a CV link that could not be read (AIV-P1-500): its request preview, asking for the work behind that link. */
  requestLink?: ((sourceId: string) => void) | null;
  previous: string | null;
  next: string | null;
};

/** The request state At a glance may act on: a read-only viewer (hiring owner) gets the chip alone, no next step (AIV-P2-163). */
export const nextStepState = (status: { state: RequestState | null; readOnly?: boolean } | undefined) =>
  status && !status.readOnly ? status.state : null;
