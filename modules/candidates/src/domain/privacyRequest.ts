// "Correct my data" (AIV-P5-061): the rules. No export kind: AIV-P5-071 (#1391) is closed as not
// planned, and until it is reopened a copy is made by hand when someone asks through the Contact page. Pure: no I/O. "Delete my data" keeps its own.
import { createHash } from 'node:crypto';

export const PRIVACY_KINDS = ['correct'] as const;
export type PrivacyKind = (typeof PRIVACY_KINDS)[number];

/**
 * `waiting` for the identity check; `lapsed` when it was not confirmed in time; `closed` when an operator closed a
 * correction that no workspace will finish.
 */
export const PRIVACY_STATUSES = ['waiting', 'verified', 'with_workspace', 'done', 'lapsed', 'closed'] as const;
export type PrivacyStatus = (typeof PRIVACY_STATUSES)[number];

/** Due this many days after it was asked, as a deletion request is. */
export const PRIVACY_DUE_DAYS = 30;
/** An unconfirmed request lapses after this long. */
export const PRIVACY_LAPSE_DAYS = 14;
const DAY = 24 * 60 * 60_000;

export const privacyDue = (requestedAt: Date) => new Date(requestedAt.getTime() + PRIVACY_DUE_DAYS * DAY);
/** From when the link was emailed: a new link lasts as long as its email says. The due date stays from the request. */
export const privacyLapses = (sentAt: Date) => new Date(sentAt.getTime() + PRIVACY_LAPSE_DAYS * DAY);

/** The only form of a link's token that is stored. The token is 32 random bytes, so it needs no salt. */
export const privacyTokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

/** A waiting request past its date is lapsed, whether or not anything has marked it yet. */
export const statusAt = (status: PrivacyStatus, lapsesAt: Date, now: Date): PrivacyStatus =>
  status === 'waiting' && lapsesAt <= now ? 'lapsed' : status;
