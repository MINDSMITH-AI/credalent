import { OFFER_TIMES_MAX } from '@credalent/interviews';
import { z } from 'zod';
import type { ScheduleError } from './schedule.ts';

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
