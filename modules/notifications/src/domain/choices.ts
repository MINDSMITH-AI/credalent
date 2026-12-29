// How a member chose to be told (AIV-P2-182): app and email per subject, quiet time and one morning email. Pure. The
// defaults need no stored row; "Sign-in and security" is not a subject here, so it cannot be turned off.
import type { TemplateName } from './email.ts';
import type { NotificationKind, NotificationSubject } from './inbox.ts';
import { nextMorning, quietUntil, workingHours } from './schedule.ts';

/** The six subjects a member chooses for, as R-Notify draws them. */
export const CHOICE_SUBJECTS = ['evidence', 'approvals', 'interviews', 'candidates', 'support', 'news'] as const;
export type ChoiceSubject = (typeof CHOICE_SUBJECTS)[number];

export type Choices = {
  /** Subjects turned off in the app. */
  appOff: ChoiceSubject[];
  /** Subjects turned off by email. */
  emailOff: ChoiceSubject[];
  quiet: boolean;
  /** "One email at 09:00" in place of many. */
  digest: boolean;
};

export const DEFAULT_CHOICES: Choices = { appOff: [], emailOff: ['candidates', 'news'], quiet: true, digest: true };

/** Every notification subject, on purpose, under one of the six (a new one fails to compile and its test). */
export const CHOICE_OF: Record<NotificationSubject, ChoiceSubject> = {
  proof_answered: 'evidence',
  guide_to_approve: 'approvals',
  guide_approved: 'approvals',
  cv_received: 'candidates',
  scorecard_due: 'interviews',
  interview_booked: 'interviews',
  // An evidence request's or an offer of times' email, and any other one about a candidate: never under "New
  // candidates", which is off by email, so a failed send is still heard of.
  email_not_delivered: 'evidence',
  candidate_email_not_delivered: 'evidence',
  support_reply: 'support',
  problem_fixed: 'support',
  support_access: 'support',
  owner_hand_over: 'approvals',
  // A legal deadline: never under a subject that is off by email.
  data_correction: 'approvals',
  operator_message: 'news',
};

/** The subjects whose event a member email already tells (AIV-P2-183): no second email, unless it is the summary's. */
export const SPOKEN_BY: Partial<Record<NotificationSubject, TemplateName>> = {
  proof_answered: 'evidence-request-answered',
  guide_to_approve: 'rubric-approval',
  guide_approved: 'rubric-approved',
  scorecard_due: 'scorecard-overdue',
  support_access: 'support-access-request',
};

type MemberEmail = {
  choice: ChoiceSubject;
  /** "One email at 09:00" sends it in the summary instead. */
  summed?: true;
  /** The member asked for it at a time ("Remind me at 17:00"): only their email choice can hold it back. */
  asked?: true;
};

/** The emails to a member about their own work. Emails to candidates, invitations and clients are not here. */
export const MEMBER_EMAILS = {
  'evidence-request-answered': { choice: 'evidence', summed: true },
  'rubric-approval': { choice: 'approvals', summed: true },
  'rubric-approved': { choice: 'approvals', summed: true },
  // No notification stands for a returned guide, so the summary cannot carry it.
  'rubric-returned': { choice: 'approvals' },
  // Carries the calendar file, which a summary cannot.
  'interview-scheduled': { choice: 'interviews' },
  'interview-time-picked': { choice: 'interviews' },
  'scorecard-reminder': { choice: 'interviews', asked: true },
  'scorecard-overdue': { choice: 'interviews', summed: true },
  // A request waits 24 hours: never held for the summary, and `latest` sends it at once when quiet time would outlast it.
  'support-access-request': { choice: 'support' },
} as const satisfies Partial<Record<TemplateName, MemberEmail>>;
export type MemberTemplate = keyof typeof MEMBER_EMAILS;

/** When a member email may go: null when their choices say it does not, otherwise `now` or after their quiet time. */
export function memberEmailAt(template: MemberTemplate, choices: Choices, now: Date, timeZone: string): Date | null {
  const rule: MemberEmail = MEMBER_EMAILS[template];
  if (choices.emailOff.includes(rule.choice)) return null;
  if (rule.asked) return now;
  if (rule.summed && choices.digest) return null;
  return choices.quiet ? quietUntil(now, timeZone) : now;
}

type Waiting = { subject: NotificationSubject; kind: NotificationKind; updatedAt: Date; ownEmailAt: Date | null };

/**
 * The "something needs you" emails that are due for rows a member has not seen (AIV-P2-183), one entry per email: "act
 * now" at once; "needs you" at the first work-day 09:00 after it was stored, together in one where they chose the
 * summary. What the subject's own email already told, or will tell (an overdue scorecard), is left to it.
 */
export function emailsDue<R extends Waiting>(
  rows: R[],
  choices: Choices,
  now: Date,
  timeZone: string,
  /** Today's "needs you" email already went. */
  summed: boolean,
): R[][] {
  // "Act now" is sent whatever the subject's choice: it must reach someone.
  const atOnce = rows.filter((r) => r.kind === 'act_now').map((r) => [r]);
  const covered = (r: R) =>
    !!SPOKEN_BY[r.subject] && (!!r.ownEmailAt || (!choices.digest && r.subject === 'scorecard_due'));
  const waiting = !workingHours(now, timeZone)
    ? []
    : rows.filter(
        (r) =>
          r.kind === 'needs_you' &&
          !choices.emailOff.includes(CHOICE_OF[r.subject]) &&
          !covered(r) &&
          nextMorning(r.updatedAt, timeZone) <= now,
      );
  if (!choices.digest) return [...atOnce, ...waiting.map((r) => [r])];
  return summed || !waiting.length ? atOnce : [...atOnce, waiting];
}

/**
 * The choices as they apply while this app sends no summary (NEEDS_YOU_SUMMARY, set by the change that gives the worker
 * what it needs to send one): each email goes alone, so none is left to a summary that never comes.
 */
export const inForce = (choices: Choices, summary: boolean): Choices =>
  summary ? choices : { ...choices, digest: false };

/** A held email that would be of no use after `latest` (an interview) goes now instead. */
export const SOON_MS = 4 * 60 * 60_000;
