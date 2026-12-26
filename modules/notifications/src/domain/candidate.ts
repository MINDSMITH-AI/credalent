// A candidate's notifications (AIV-P2-193, ADR-028): which rows their applications and answered questions call for, and
// which emails their choices stop. Pure: ids and times only; the words are built when a row is read.
import { daysBefore, KEPT_DAYS, type NotificationKind } from './inbox.ts';
import type { TemplateName } from './email.ts';

export const CANDIDATE_SUBJECTS = ['received', 'proof_asked', 'interview', 'news', 'answer'] as const;
export type CandidateSubject = (typeof CANDIDATE_SUBJECTS)[number];

const KIND_OF: Record<CandidateSubject, NotificationKind> = {
  received: 'good_to_know',
  proof_asked: 'needs_you',
  interview: 'needs_you',
  news: 'good_to_know',
  answer: 'good_to_know',
};

/** One linked application, as the candidate may already see it in My applications, plus when a person acted. */
export type ApplicationFacts = {
  applicationId: string;
  receivedAt: Date;
  /** The request a person sent that waits for the candidate. */
  requestId: string | null;
  /** Booked interviews still to come. */
  interviews: readonly { round: number; scheduledAt: Date }[];
  /** When a person last decided on it (a recorded decision, or a removal from the job); null before that. */
  decidedAt: Date | null;
};

/** A question of theirs the team has answered: its latest answer. */
export type AnswerFacts = { requestId: string; messageId: string; answeredAt: Date };

export type CandidateEvent = {
  /** One row per account and key; a later `version` of it makes the row new again. */
  key: string;
  subject: CandidateSubject;
  kind: NotificationKind;
  applicationId: string | null;
  refId: string | null;
  version: string;
  /** When the person acted; null while the thing asked for is still open. */
  at: Date | null;
};

const event = (
  subject: CandidateSubject,
  id: string,
  fields: Omit<CandidateEvent, 'key' | 'subject' | 'kind'>,
): CandidateEvent => ({ key: `${subject}:${id}`, subject, kind: KIND_OF[subject], ...fields });

export function candidateEvents(
  applications: readonly ApplicationFacts[],
  answers: readonly AnswerFacts[],
): CandidateEvent[] {
  return [
    ...applications.flatMap(({ applicationId, receivedAt, requestId, interviews, decidedAt }) => {
      const rounds = new Map<number, Date>();
      // One row a round: a panel's interviewers share it.
      for (const { round, scheduledAt } of interviews.toSorted((a, b) => +a.scheduledAt - +b.scheduledAt))
        if (!rounds.has(round)) rounds.set(round, scheduledAt);
      return [
        event('received', applicationId, {
          applicationId,
          refId: null,
          version: '',
          at: receivedAt,
        }),
        ...(requestId
          ? [event('proof_asked', requestId, { applicationId, refId: requestId, version: '', at: null })]
          : []),
        ...[...rounds].map(([round, scheduledAt]) =>
          event('interview', `${applicationId}:${round}`, {
            applicationId,
            refId: null,
            version: scheduledAt.toISOString(),
            at: null,
          }),
        ),
        ...(decidedAt
          ? [
              event('news', applicationId, {
                applicationId,
                refId: null,
                version: decidedAt.toISOString(),
                at: decidedAt,
              }),
            ]
          : []),
      ];
    }),
    ...answers.map(({ requestId, messageId, answeredAt }) =>
      event('answer', requestId, { applicationId: null, refId: requestId, version: messageId, at: answeredAt }),
    ),
  ];
}

/** Whether an event is too old to be listed: it would be purged at once (ADR-028 point 7). */
export const expired = ({ at }: Pick<CandidateEvent, 'at'>, now: Date) =>
  at !== null && at < daysBefore(now, KEPT_DAYS);

// The drawn "Email" switches. "interview" is not one of them: every interview email asks the candidate to pick or keep a
// time, so it is always sent.
export const CHOICE_SUBJECTS = ['asked', 'interview', 'news', 'card'] as const;
export type ChoiceSubject = (typeof CHOICE_SUBJECTS)[number];
export const SWITCHABLE = ['asked', 'news', 'card'] as const;
export type SwitchableSubject = (typeof SWITCHABLE)[number];
/** No card email exists yet, and the artboard draws its switch off. */
export const DEFAULT_CHOICES: Record<SwitchableSubject, boolean> = { asked: true, news: true, card: false };

/**
 * The emails a switched-off subject stops. Never the first ask (the request, the times, the invitation, a code), which
 * the candidate has to act on, nor a recruiter's own message, whose words are in no list.
 */
export const MUTED_TEMPLATES: Partial<Record<TemplateName, 'asked' | 'news'>> = {
  'evidence-request-reminder': 'asked',
  'decision-advance': 'news',
  'decision-not-advanced': 'news',
  'application-received': 'news',
};
