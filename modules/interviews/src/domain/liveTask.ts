// A live task during the interview (AIV-P2-055): the interviewer reveals a short task, the candidate answers it on a
// signed link, `/t/<token>`, and the interviewer rates what they did. Pure. Nothing here scores the answer: it is
// evidence the interviewer rates (AGENTS.md 1.5), and the disclosure and a request for time are never a mark.
import { z } from 'zod';
import { AI_POLICIES } from './guide.ts';

/** `revealed`: link made, not opened. `opened`: the time box runs. `submitted`: answered (or time up). `closed`: ended by the interviewer, or never opened in time. */
export const ATTEMPT_STATUSES = ['revealed', 'opened', 'submitted', 'closed'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];
export const ANSWER_FORMATS = ['text', 'code'] as const;
export type AnswerFormat = (typeof ANSWER_FORMATS)[number];
export type AiPolicy = (typeof AI_POLICIES)[number];

export const ANSWER_MAX = 20_000;
export const DISCLOSURE_MAX = 1_000;
export const TITLE_MAX = 120;
/** The guide's own range for a task's suggested time (domain/guide.ts). */
export const MINUTES_MIN = 5;
export const MINUTES_MAX = 20;
/** The link closes this long after reveal, unless extra time moves it. */
const LINK_MS = 2 * 3_600_000;
/** "Give 10 more minutes". */
export const EXTRA_MINUTES = 10;
/** A save that left the browser as the time box ended is still taken; after this the last saved answer is the one sent. */
const GRACE_MS = 10_000;

/** The task as the candidate sees it, copied when revealed so a later change to the guide or library changes nothing. */
export type TaskSnapshot = { title: string; scenario: string; aiPolicy: AiPolicy; minutes: number };

/** A revealed task. Only the SHA-256 of the link's token is stored. `answer` and `disclosure` are personal data. */
export type LiveTaskAttempt = TaskSnapshot & {
  id: string;
  workspaceId: string;
  interviewId: string;
  jobId: string;
  competencyId: string;
  tokenHash: string;
  status: AttemptStatus;
  revealedAt: Date;
  openedAt: Date | null;
  submittedAt: Date | null;
  closesAt: Date;
  extraMinutes: number;
  /** When the candidate chose "Ask for more time"; null after the interviewer gives it. Never read by a rating or score. */
  timeRequestedAt: Date | null;
  answer: string;
  answerFormat: AnswerFormat;
  disclosure: string;
};

/** A task in the workspace library: no candidate data, only the task and where it was saved from. */
export type LibraryTask = TaskSnapshot & {
  id: string;
  workspaceId: string;
  competencyName: string;
  sourceJobId: string;
  createdBy: string;
  createdAt: Date;
};

export const revealInputSchema = z.strictObject({
  source: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('guide'), competencyId: z.uuid() }),
    z.strictObject({ kind: z.literal('library'), taskId: z.uuid() }),
  ]),
  title: z.string().trim().min(1).max(TITLE_MAX),
  aiPolicy: z.enum(AI_POLICIES),
  minutes: z.number().int().min(MINUTES_MIN).max(MINUTES_MAX),
});
export type RevealInput = z.input<typeof revealInputSchema>;

export const answerInputSchema = z.strictObject({
  answer: z.string().max(ANSWER_MAX),
  format: z.enum(ANSWER_FORMATS),
  disclosure: z.string().max(DISCLOSURE_MAX),
});
export type AnswerInput = z.infer<typeof answerInputSchema>;

/** The link closes 2 hours after reveal. */
export const linkCloses = (revealedAt: Date) => new Date(revealedAt.getTime() + LINK_MS);

/** The candidate's page for the task: the random token only (AGENTS.md 1.2). */
export const taskPath = (token: string) => `/t/${token}`;

type Timed = Pick<LiveTaskAttempt, 'status' | 'openedAt' | 'submittedAt' | 'closesAt' | 'minutes' | 'extraMinutes'>;

/** When the time box ends: the suggested minutes and any extra time from opening, never past the link's close. */
export const answerDeadline = ({ openedAt, minutes, extraMinutes, closesAt }: Timed): Date | null =>
  openedAt && new Date(Math.min(openedAt.getTime() + (minutes + extraMinutes) * 60_000, closesAt.getTime()));

/**
 * The attempt as it stands at `now`, with no timer: an opened one whose time box (and its grace) has passed was
 * submitted with its last saved answer at the deadline; a revealed one never opened by its close is closed.
 */
export function attemptAt<T extends Timed>(attempt: T, now: Date): T {
  const deadline = answerDeadline(attempt);
  if (attempt.status === 'opened' && deadline && now.getTime() >= deadline.getTime() + GRACE_MS)
    return { ...attempt, status: 'submitted', submittedAt: deadline };
  if (attempt.status === 'revealed' && now >= attempt.closesAt) return { ...attempt, status: 'closed' };
  return attempt;
}

/** Still taking the candidate: revealed or opened, and within its close (an opened one, within its time box). */
export const takesAnswers = (attempt: Timed, now: Date) => {
  const { status } = attemptAt(attempt, now);
  return status === 'revealed' || status === 'opened';
};

/** The time from opening to the answer, in whole seconds; null before it is answered. */
export const secondsTaken = ({ openedAt, submittedAt }: Pick<LiveTaskAttempt, 'openedAt' | 'submittedAt'>) =>
  openedAt && submittedAt ? Math.max(0, Math.round((submittedAt.getTime() - openedAt.getTime()) / 1000)) : null;

/** The time box left at `now`, in milliseconds: the whole suggested time before opening. */
export const remainingMs = (attempt: Timed, now: Date) => {
  const deadline = answerDeadline(attempt);
  return deadline ? Math.max(0, deadline.getTime() - now.getTime()) : (attempt.minutes + attempt.extraMinutes) * 60_000;
};

/** Extra time moves the time box and the link's close together. */
export const withExtraTime = <T extends Pick<LiveTaskAttempt, 'closesAt' | 'extraMinutes'>>(attempt: T): T => ({
  ...attempt,
  extraMinutes: attempt.extraMinutes + EXTRA_MINUTES,
  closesAt: new Date(attempt.closesAt.getTime() + EXTRA_MINUTES * 60_000),
});
