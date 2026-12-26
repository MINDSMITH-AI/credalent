import type { Tx } from '@credalent/db';
import type { JobResource } from '@credalent/workspaces';
import { clashingAt, InterviewError, type Clash, type Interview } from '../domain/interview.ts';
import type { InterviewStore } from './interviews.ts';

/** A workspace-scoped transaction: a member's context, or the system's behind a candidate's signed link. */
export type Scope = { tx: Tx; workspaceId: string };
type Slot = { scheduledAt: Date; interviewerUserId: string };

export type SlotPorts<C extends Scope> = {
  storeFor(tx: Tx): Pick<InterviewStore, 'findDraft' | 'list'>;
  canInterview(ctx: C, userId: string, job: JobResource): Promise<boolean>;
  now(): Date;
};

/**
 * The rules of an interview's time, shared by a member's scheduling and the candidate's pick (AIV-P1-312). They read only,
 * and authorise nothing: the caller has.
 */
export function slotRules<C extends Scope>({ storeFor, canInterview, now }: SlotPorts<C>) {
  /**
   * The interview, when there is one yet, has no time, the time is after now, and the interviewer may interview on the
   * job and inherits no draft. Returns the interviewer's other interviews within the hour.
   */
  async function openSlotClash(ctx: C, job: JobResource, interview: Interview | null, slot: Slot): Promise<Clash[]> {
    // A booked one is moved by rescheduleInterview.
    if (interview && interview.status !== 'to_schedule') throw new InterviewError('not_schedulable');
    if (slot.scheduledAt <= now()) throw new InterviewError('time_in_past');
    if (!(await canInterview(ctx, slot.interviewerUserId, job))) throw new InterviewError('interviewer_not_on_job');
    const store = storeFor(ctx.tx);
    // SAFETY: a draft is its interviewer's unsubmitted word (holdsScorecard): a new interviewer never inherits it.
    if (
      interview &&
      slot.interviewerUserId !== interview.interviewerUserId &&
      (await store.findDraft(ctx.workspaceId, interview.id))
    )
      throw new InterviewError('interviewer_has_draft');
    return interviewerClash(ctx, slot, interview ? [interview.id] : []);
  }

  /** The interviewer's other interviews within the hour of the slot, leaving out `except`. */
  async function interviewerClash(ctx: C, slot: Slot, except: string[]): Promise<Clash[]> {
    const held = await storeFor(ctx.tx).list(ctx.workspaceId, ['scheduled', 'in_progress'], slot.interviewerUserId);
    return clashingAt(
      slot.scheduledAt,
      held.filter((other) => !except.includes(other.id)),
    ).map((clashAt) => ({ interviewerUserId: slot.interviewerUserId, clashAt }));
  }

  /** Whether an offered time can no longer be booked (AIV-P1-312), for any of the reasons above. */
  async function slotGone(ctx: C, job: JobResource, interview: Interview, slot: Slot): Promise<boolean> {
    try {
      return (await openSlotClash(ctx, job, interview, slot)).length > 0;
    } catch (error) {
      if (error instanceof InterviewError) return true;
      throw error;
    }
  }

  return { openSlotClash, interviewerClash, slotGone };
}
