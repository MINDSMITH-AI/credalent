import type { MeetingTool } from '@credalent/interviews';
import { z } from 'zod';

// AIV-P2-090: the candidate's invitation for the slot the recruiter picked, drafted as a preview after the schedule is
// saved, and sent only when they choose "Send invitation".

/** What "Send invitation" posts: the interview and the slot the preview showed, so a moved interview sends nothing. */
export const sendInvitationSchema = z.strictObject({ interviewId: z.uuid(), scheduledAt: z.iso.datetime() });
export type SendInvitationInput = z.infer<typeof sendInvitationSchema>;

export type InvitationError = 'pastTime' | 'noEmail' | 'changed' | 'failed';
/** `sent` also when this slot's invitation was already sent: a repeat or double click sends nothing more. */
export type SendInvitationResult = { ok: true } | { ok: false; error: InvitationError };

/**
 * "Create link" where Credalent's email is off (AIV-P1-307): the link, `<origin>/i/<token>`, and the invitation text with
 * it, shown once for the person to copy. `noEmail` never comes back: no address is needed.
 */
export type CreateLinkResult =
  { ok: true; url: string; text: string } | { ok: false; error: Exclude<InvitationError, 'noEmail'> };

/**
 * What the preview reads of the stored interview once the time is saved (AIV-P1-774): the address it goes to, and the
 * call tool (AIV-P1-199), null with no meeting link. The dialog's row is from before the save, so it says neither.
 */
export type StoredInvitation = { email: string | null; meetingTool: MeetingTool | null };

/** The draft the preview shows, from the row and the time and interviewer just saved. */
export type InvitationDraft = {
  interviewId: string;
  /** Null: the person has no name yet. */
  candidate: string | null;
  job: string;
  round: number;
  roundName: string | null;
  interviewer: string;
  /** ISO time of the slot. */
  scheduledAt: string;
  competencies: string[];
  /** The time was moved (AIV-P1-310): an invitation sent before shows the old one, and the preview says so. */
  moved: boolean;
};
