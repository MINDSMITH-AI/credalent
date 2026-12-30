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
/** The candidate's page counts as open when it asked this recently (AIV-P2-102); Credalent cannot see the call itself. */
export const PAGE_OPEN_MS = 30_000;

/** Extra time agreed before the interview (AIV-P1-200): 50 % more, rounded up to a minute. */
export const agreedExtraMinutes = (minutes: number) => Math.ceil(minutes / 2);

/**
 * Lines of the candidate's own file they are asked to explain (AIV-P2-103, "explain your own code"), copied from the
 * stored evidence when sent. Personal data: database only (AGENTS.md 1.2).
 */
export type OwnCode = { itemId: string; path: string; startLine: number; endLine: number; excerpt: string };
export const CODE_LINES_MAX = 200;

/** The lines as shown and cited: the first 200 of the range. */
export function shownCode({ itemId, path, startLine, excerpt }: OwnCode): OwnCode {
  const lines = excerpt.split('\n').slice(0, CODE_LINES_MAX);
  return { itemId, path, startLine, endLine: startLine + lines.length - 1, excerpt: lines.join('\n') };
}

/** A task is a warm-up when it is multiple choice. */
export const isWarmUp = ({ options }: Pick<LiveTaskAttempt, 'options'>) => options !== null;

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
  /** Sent to the candidate's interview page (AIV-P2-102), not by a link: its token was never shown to anyone. */
  sentToPage: boolean;
  /** A multiple-choice warm-up's 2 to 6 options (AIV-P2-102); null for a written task. Its answer is never evidence. */
  options: string[] | null;
  /** The candidate's own lines this task asks about (AIV-P2-103); null for any other task. */
  code: OwnCode | null;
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

/** The guide's or library's own task. */
export const originSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('guide'), competencyId: z.uuid() }),
  z.strictObject({ kind: z.literal('library'), taskId: z.uuid() }),
]);
export type TaskOrigin = z.infer<typeof originSchema>;

/** A task's scenario, as the guide's own range (domain/guide.ts). */
export const SCENARIO_MAX = 2_000;

const OPTION_MAX = 200;
const OPTIONS_MIN = 2;
const OPTIONS_MAX = 6;

export const revealInputSchema = z.strictObject({
  source: z.discriminatedUnion('kind', [
    ...originSchema.options,
    // "Use this variant" (AIV-P2-056): the variant the interviewer was shown beside the task it was made from.
    z.strictObject({
      kind: z.literal('variant'),
      of: originSchema,
      scenario: z.string().trim().min(1).max(SCENARIO_MAX),
    }),
    // The candidate's own lines (AIV-P2-103), named by the evidence item that cites them, never by path or text.
    // `question`: the one previewed, to refuse a send whose question has changed since; the server's text is what is sent.
    z.strictObject({
      kind: z.literal('explain_own_code'),
      itemId: z.uuid(),
      finding: z.number().int().min(0),
      question: z.string().max(SCENARIO_MAX),
    }),
    // A task the interviewer writes for this interview (AIV-P1-784): their words, on one of its competencies.
    z.strictObject({
      kind: z.literal('own'),
      competencyId: z.uuid(),
      scenario: z.string().trim().min(1).max(SCENARIO_MAX),
    }),
  ]),
  title: z.string().trim().min(1).max(TITLE_MAX),
  aiPolicy: z.enum(AI_POLICIES),
  minutes: z.number().int().min(MINUTES_MIN).max(MINUTES_MAX),
  // A multiple-choice warm-up (AIV-P2-102): the scenario is its question; no answer of it is ever evidence.
  options: z
    .array(z.string().trim().min(1).max(OPTION_MAX))
    .min(OPTIONS_MIN)
    .max(OPTIONS_MAX)
    .refine((all) => new Set(all).size === all.length)
    .optional(),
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

// The AI helper on an AI-allowed task (AIV-P2-056): the candidate's own tool, its every prompt and reply shared with the
// interviewer. It grades nothing and nothing scores or ranks from it (AGENTS.md 1.5).

/**
 * What one attempt's AI helper may spend: at or past any cap no model call is made and the panel says the allowance is
 * used. A prompt longer than `promptChars` is refused before anything else.
 */
export const ASSIST_CAPS = { prompts: 20, tokens: 20_000, perMinute: 6, promptChars: 2_000 } as const;

/** One prompt and its reply, as stored in `interviews.live_task_prompt`. Personal data: database only (AGENTS.md 1.2). */
export type AssistTurn = {
  id: string;
  workspaceId: string;
  attemptId: string;
  /** 1, 2, … in the order sent. */
  sequence: number;
  prompt: string;
  /** Null while its model call runs: the prompt counts against the allowance before the reply is in. */
  reply: string | null;
  inputTokens: number;
  outputTokens: number;
  at: Date;
};

export const assistPromptSchema = z.string().trim().min(1).max(ASSIST_CAPS.promptChars);

/**
 * Whether the attempt has used its AI allowance at `now`: 20 prompts, 20,000 tokens, or 6 prompts in the last minute.
 * One call may end past the token cap by its own size, as the workspace's daily budget does (it is a cap, not a meter).
 */
export const allowanceUsed = (trail: readonly Pick<AssistTurn, 'inputTokens' | 'outputTokens' | 'at'>[], now: Date) =>
  trail.length >= ASSIST_CAPS.prompts ||
  trail.reduce((sum, t) => sum + t.inputTokens + t.outputTokens, 0) >= ASSIST_CAPS.tokens ||
  trail.filter((t) => now.getTime() - t.at.getTime() < 60_000).length >= ASSIST_CAPS.perMinute;

/** The turns with a reply: what the model, the candidate and the interviewer see. */
export const answered = <T extends Pick<AssistTurn, 'reply'>>(trail: readonly T[]) =>
  trail.filter((t): t is T & { reply: string } => t.reply !== null);

/** The next turn's number: after the highest, so a dropped turn's number is never reused for a turn still running. */
export const nextSequence = (trail: readonly Pick<AssistTurn, 'sequence'>[]) =>
  Math.max(0, ...trail.map((t) => t.sequence)) + 1;

/** A task's text as compared for sameness: case, spacing and punctuation aside. */
const bare = (text: string) =>
  text
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}%]+/gu, ' ')
    .trim();

/** Whether a drafted variant is a task already revealed on the job, or the original itself (AIV-P2-056). */
export const sameTask = (variant: string, others: readonly string[]) => others.some((o) => bare(o) === bare(variant));
