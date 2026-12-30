import { OFFER_TIMES_MAX } from '@credalent/interviews';
import { z } from 'zod';
import type { InterviewRow } from './interviews.ts';
import type { InterviewerOption, ScheduleError } from './schedule.ts';

// AIV-P1-312: the recruiter offers the candidate one to three times to choose from. The preview checks them and writes
// nothing; "Send" stores the offer and sends or returns its link.

export { OFFER_TIMES_MAX };

/** What the preview posts; the times are UTC instants. */
export const timeOfferSchema = z.strictObject({
  interviewId: z.uuid(),
  interviewerUserId: z.uuid(),
  times: z
    .array(z.iso.datetime())
    .min(1, 'noTime')
    .max(OFFER_TIMES_MAX, 'tooMany')
    .refine((times) => new Set(times.map((at) => Date.parse(at))).size === times.length, 'sameTime'),
});
export type TimeOfferInput = z.infer<typeof timeOfferSchema>;

/** What the confirm posts: the same times, with the id made with the preview, so confirming twice is one offer. */
export const sendTimeOfferSchema = timeOfferSchema.extend({ offerId: z.uuid() });
export type SendTimeOfferInput = z.infer<typeof sendTimeOfferSchema>;

/** Why the recruiter copies the link: sending is off here (OUTBOUND), or the candidate has no email on record. */
export type LinkReason = 'off' | 'noEmail';

/** The three reasons the schema names, which the dialog says before asking the server too. */
export const TIMES_PROBLEMS = ['noTime', 'tooMany', 'sameTime'] as const;

type Refused =
  | {
      status: 'refused';
      error:
        | Extract<ScheduleError, 'pastTime' | 'noInterviewer' | 'notOnJob' | 'hasDraft' | 'changed'>
        | (typeof TIMES_PROBLEMS)[number]
        /** The job is closed, or the candidate withdrew or was not advanced. */
        | 'notInterviewing'
        | 'failed';
    }
  /** The interviewer already has an interview within the hour of the offered `at` (both ISO). */
  | { status: 'clash'; at: string; clashAt: string };

/** The server decides how the link will go out (`linkReason` null: by email), so the preview says what will happen. */
export type TimeOfferPreview =
  { status: 'ready'; offerId: string; linkReason: LinkReason | null; expiresAt: string } | Refused;

/** `linked`: the link's path, returned this once for the recruiter to copy. */
export type TimeOfferResult = { status: 'sent' } | { status: 'linked'; path: string; reason: LinkReason } | Refused;

/**
 * Where an interview's offer stands, for who may schedule: `undelivered` when its email never arrived, `allGone` while
 * no time can be booked but the link still opens (one may come free again), `closed` once the link has ended.
 */
export type OfferState = { state: 'waiting'; until: string } | { state: 'undelivered' | 'allGone' | 'closed' };

/** What "Withdraw the times" posts (AIV-P1-784). */
export const withdrawTimesSchema = z.strictObject({ interviewId: z.uuid() });
/** `changed`: a time was chosen or booked meanwhile, so nothing was withdrawn. */
export type WithdrawTimesResult = 'withdrawn' | 'changed' | 'failed';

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
  problem: Refused | null;
  onPreview: () => Promise<void>;
  /** The checked times (ISO) and how the link will go out; null while the times are being chosen. */
  preview: {
    offerId: string;
    interviewerUserId: string;
    times: string[];
    linkReason: LinkReason | null;
    expiresAt: string;
  } | null;
  /** Back to the times: nothing was sent. */
  onBack: () => void;
  /** Resolves false when it was refused, shown as `problem`. */
  onSend: () => Promise<boolean>;
  /** After the send: by email, or the link to copy, shown this once. */
  done: { link: { url: string; reason: LinkReason } | null } | null;
  copied: 'copied' | 'failed' | null;
  onCopy: () => void;
  /** "Withdraw the times" (AIV-P1-784): the row whose preview is open, and what the last one did. */
  withdraw: {
    row: InterviewRow | null;
    error: Exclude<WithdrawTimesResult, 'withdrawn'> | null;
    /** Whose times were withdrawn last, to say so. */
    done: InterviewRow | null;
    onAsk: (row: InterviewRow) => void;
    onCancel: () => void;
    /** Rejects when it was refused, with `error` saying why. */
    onConfirm: () => Promise<void>;
  };
};
