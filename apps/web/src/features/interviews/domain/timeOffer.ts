import { OFFER_TIMES_MAX } from '@credalent/interviews';
import { z } from 'zod';
import type { InterviewRow } from './interviews.ts';
import type { InterviewerOption, ScheduleError } from './schedule.ts';

// AIV-P1-312: the recruiter offers the candidate one to three times to choose from. The preview checks them and writes
// nothing; "Send" stores the offer and sends or returns its link.

export { OFFER_TIMES_MAX };

/** What the preview and the send both post; the times are UTC instants. */
export const timeOfferSchema = z.strictObject({
  interviewId: z.uuid(),
  interviewerUserId: z.uuid(),
  times: z.array(z.iso.datetime()).min(1).max(OFFER_TIMES_MAX),
});
export type TimeOfferInput = z.infer<typeof timeOfferSchema>;

/** Why the recruiter copies the link: sending is off here (OUTBOUND), or the candidate has no email on record. */
export type LinkReason = 'off' | 'noEmail';

type Refused =
  | { status: 'refused'; error: Extract<ScheduleError, 'pastTime' | 'notOnJob' | 'hasDraft' | 'changed' | 'failed'> }
  /** The interviewer already has an interview within the hour of the offered `at` (both ISO). */
  | { status: 'clash'; at: string; clashAt: string };

/** The server decides how the link will go out (`linkReason` null: by email), so the preview says what will happen. */
export type TimeOfferPreview = { status: 'ready'; linkReason: LinkReason | null; expiresAt: string } | Refused;

/** `linked`: the link's path, returned this once for the recruiter to copy. */
export type TimeOfferResult = { status: 'sent' } | { status: 'linked'; path: string; reason: LinkReason } | Refused;

/** Where an interview's offer stands, for who may schedule: `closed` once every time is gone or past. */
export type OfferState = { state: 'waiting'; until: string } | { state: 'closed' };

/** One of the dialog's three times, as its fields hold it; both empty offers nothing. */
export type TimeField = { date: string; time: string };

/** "Let Huda pick a time": the times, the preview, then "sent" or the link to copy. */
export type TimeOfferView = {
  /** By interview id. */
  offers: Record<string, OfferState>;
  interviewers: InterviewerOption[];
  row: InterviewRow | null;
  /** `times`: the free times "Find a time" suggests, as ISO instants. */
  onOpen: (row: InterviewRow, times: string[]) => void;
  onClose: () => void;
  timeZone: string;
  interviewerUserId: string;
  onInterviewerChange: (userId: string) => void;
  fields: TimeField[];
  onFieldChange: (index: number, field: Partial<TimeField>) => void;
  pending: boolean;
  /** Nothing typed, the same time twice, or the server's refusal. */
  problem: 'noTime' | 'sameTime' | 'noInterviewer' | Refused | null;
  onPreview: () => Promise<void>;
  /** The checked times (ISO) and how the link will go out; null while the times are being chosen. */
  preview: { times: string[]; linkReason: LinkReason | null; expiresAt: string } | null;
  /** Back to the times: nothing was sent. */
  onBack: () => void;
  /** Resolves false when it was refused, shown as `problem`. */
  onSend: () => Promise<boolean>;
  /** After the send: by email, or the link to copy, shown this once. */
  done: { link: { url: string; reason: LinkReason } | null } | null;
  copied: 'copied' | 'failed' | null;
  onCopy: () => void;
};
