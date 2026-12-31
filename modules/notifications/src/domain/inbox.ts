// The in-app notifications' rules (AIV-P2-179, ADR-028): for each thing that happens, its kind, who is told and what
// it groups with; and when the work it asks for is done. No names or message text anywhere: ids only.

export const NOTIFICATION_KINDS = ['good_to_know', 'needs_you', 'act_now'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

type MemberRole = 'owner' | 'admin' | 'recruiter' | 'hiring_owner' | 'interviewer';
const RECRUITING = ['owner', 'admin', 'recruiter'] as const;
const EVERYONE = ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'] as const;

/**
 * What a notification is about, its kind and the roles that may still read it (checked on every read, with the job
 * grant). `support_reply` (AIV-P2-186), `problem_fixed` (AIV-P2-189) and
 * `operator_message` (AIV-P2-190), `support_access` (AIV-P5-060) and `owner_hand_over` (AIV-P2-233) are stored by
 * `storeNotification`.
 */
export const SUBJECTS = {
  proof_answered: { kind: 'needs_you', roles: RECRUITING },
  guide_to_approve: { kind: 'needs_you', roles: ['owner', 'admin', 'hiring_owner'] },
  guide_approved: { kind: 'needs_you', roles: RECRUITING },
  cv_received: { kind: 'good_to_know', roles: RECRUITING },
  scorecard_due: { kind: 'needs_you', roles: EVERYONE },
  interview_booked: { kind: 'good_to_know', roles: EVERYONE },
  /** An evidence request's or an offer of times' email: what My desk asks to send again. */
  email_not_delivered: { kind: 'needs_you', roles: RECRUITING },
  /** Another email about a candidate (a decision, a recruiter's message): no desk task closes it. */
  candidate_email_not_delivered: { kind: 'needs_you', roles: RECRUITING },
  support_reply: { kind: 'needs_you', roles: EVERYONE },
  operator_message: { kind: 'good_to_know', roles: EVERYONE },
  /** A Credalent operator asks an admin for support access (AIV-P5-060); gone once answered or lapsed. */
  support_access: { kind: 'needs_you', roles: ['owner', 'admin'] },
  /** The owner asks one admin to take the workspace over (AIV-P2-233); gone once the request no longer waits. */
  owner_hand_over: { kind: 'needs_you', roles: ['owner', 'admin'] },
  /** A candidate's correction request waits on the workspace's admins (AIV-P5-061); gone once done or closed. */
  data_correction: { kind: 'needs_you', roles: ['owner', 'admin'] },
  /** A known problem the member follows was marked fixed (AIV-P2-189). */
  problem_fixed: { kind: 'good_to_know', roles: EVERYONE },
} as const satisfies Record<string, { kind: NotificationKind; roles: readonly MemberRole[] }>;

export type NotificationSubject = keyof typeof SUBJECTS;

/** News rather than waiting work: once seen, the next event starts the count again. */
export const RESTARTS_WHEN_SEEN: readonly NotificationSubject[] = ['cv_received', 'interview_booked', 'guide_approved'];
export const SUBJECT_NAMES = Object.keys(SUBJECTS) as [NotificationSubject, ...NotificationSubject[]];

export const subjectsFor = (role: MemberRole): NotificationSubject[] =>
  SUBJECT_NAMES.filter((s) => (SUBJECTS[s].roles as readonly MemberRole[]).includes(role));

/** Who is told, resolved by the handler against today's roles and job grants. */
export type Recipient =
  /** Every active admin and recruiter. */
  | { type: 'recruiters' }
  /** That recruiter, or every recruiter when they no longer recruit. */
  | { type: 'recruiter'; userId: string }
  | { type: 'hiring_owner' }
  /** That member, if they can still see the job (an interviewer). */
  | { type: 'member'; userId: string };

export type Happened = { jobId: string } & (
  | { event: 'proof_sent'; candidateId: string; askedBy: string }
  | { event: 'guide_sent' }
  | { event: 'guide_approved'; approvedBy?: string | null; hasCvs?: boolean }
  | { event: 'cv_arrived'; candidateId: string }
  | { event: 'scorecard_due'; candidateId: string; interviewId: string; interviewer: string; scheduledAt: Date }
  | { event: 'interview_booked'; candidateId: string; interviewId: string; interviewer: string }
  | { event: 'email_returned'; candidateId: string | null; sentBy: string | null; onDesk: boolean }
);

export type Notice = {
  subject: NotificationSubject;
  /** Overrides the subject's usual kind. */
  kind?: NotificationKind;
  groupKey: string;
  to: Recipient;
  jobId: string;
  candidateId: string | null;
  /** The one record it is about (an interview), for opening it and for closing it. */
  refId: string | null;
};

export function noticeFor(h: Happened): Notice {
  const notice = (
    subject: NotificationSubject,
    to: Recipient,
    more: Partial<Pick<Notice, 'kind' | 'groupKey' | 'candidateId' | 'refId'>> = {},
  ): Notice => ({
    subject,
    to,
    jobId: h.jobId,
    // One open row per subject and job, so many become one with a count.
    groupKey: `${subject}:${h.jobId}`,
    candidateId: null,
    refId: null,
    ...more,
  });
  switch (h.event) {
    case 'proof_sent':
      return notice('proof_answered', { type: 'recruiter', userId: h.askedBy }, { candidateId: h.candidateId });
    case 'guide_sent':
      return notice('guide_to_approve', { type: 'hiring_owner' });
    case 'guide_approved':
      // The job is its one record, so the first CV closes it; with CVs already in there is nothing to do but know
      // (AIV-P1-786).
      return notice(
        'guide_approved',
        { type: 'recruiters' },
        { refId: h.jobId, ...(h.hasCvs && { kind: 'good_to_know' as const }) },
      );
    case 'cv_arrived':
      return notice('cv_received', { type: 'recruiters' }, { candidateId: h.candidateId });
    case 'scorecard_due':
      return notice(
        'scorecard_due',
        { type: 'member', userId: h.interviewer },
        {
          // Per interview and time: a moved interview is due again, the same one is told once.
          groupKey: `scorecard_due:${h.interviewId}:${h.scheduledAt.getTime()}`,
          candidateId: h.candidateId,
          refId: h.interviewId,
        },
      );
    case 'interview_booked':
      return notice(
        'interview_booked',
        { type: 'member', userId: h.interviewer },
        { candidateId: h.candidateId, refId: h.interviewId },
      );
    case 'email_returned':
      return notice(
        h.onDesk ? 'email_not_delivered' : 'candidate_email_not_delivered',
        h.sentBy ? { type: 'recruiter', userId: h.sentBy } : { type: 'recruiters' },
        { candidateId: h.candidateId },
      );
  }
}

/** How far back the scorecard sweep looks, so a worker that was down for days still tells the interviewer. */
export const SCORECARD_DUE_DAYS = 7;
/** How long a notification is kept after its last change (ADR-028 point 7). */
export const KEPT_DAYS = 90;
export const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

/**
 * What still waits on the member, read through the module contracts My desk reads (never a second rule), as how many
 * things wait by job (answered requests not yet closed, scoring guides sent to them, emails to send again) or, for
 * `scorecard_due`, by interview.
 */
export type StillWaiting = {
  proof_answered?: ReadonlyMap<string, number>;
  guide_to_approve?: ReadonlyMap<string, number>;
  scorecard_due?: ReadonlyMap<string, number>;
  email_not_delivered?: ReadonlyMap<string, number>;
};

/** How much of a row's work still waits: 0 when it was done elsewhere, null for a subject with nothing to check. */
export function leftOf(
  row: { subject: NotificationSubject; jobId: string | null; refId: string | null },
  waiting: StillWaiting,
): number | null {
  if (!(row.subject in waiting)) return null;
  const key = row.subject === 'scorecard_due' ? row.refId : row.jobId;
  return key === null ? null : (waiting[row.subject as keyof StillWaiting]?.get(key) ?? 0);
}

type Place = {
  subject: NotificationSubject;
  kind?: NotificationKind;
  jobId: string | null;
  candidateId: string | null;
  refId: string | null;
};

/** The exact place in the app a notification opens (AIV-P2-180; the email's one button, AIV-P2-183). Opaque ids only. */
export function pathOf({ subject, kind, jobId, candidateId, refId }: Place): string {
  const job = jobId ? `/app/jobs/${jobId}` : '/app/jobs';
  const person = candidateId && jobId ? `/app/candidates/${candidateId}?job=${jobId}` : null;
  const interview = refId ? `/app/interviews/${refId}` : '/app/interviews';
  switch (subject) {
    case 'proof_answered':
      return person ?? job;
    case 'guide_to_approve':
      return `${job}/rubric`;
    case 'guide_approved':
      // As news (CVs already in) it asks for none.
      return kind === 'good_to_know' ? `${job}/candidates` : `${job}/import`;
    case 'cv_received':
      return '/app/inbox';
    case 'scorecard_due':
    case 'interview_booked':
      return interview;
    case 'email_not_delivered':
      return person ?? `${job}/requests`;
    case 'candidate_email_not_delivered':
      return person ?? job;
    case 'support_access':
      return '/app/settings/support-access';
    case 'owner_hand_over':
      return '/app/settings/members/roles';
    case 'data_correction':
      return '/app/settings/data-requests';
    case 'problem_fixed':
      return '/app/help';
    case 'support_reply':
      return refId ? `/app/help/${refId}` : '/app/help';
    case 'operator_message':
      return '/app/notifications';
  }
}
