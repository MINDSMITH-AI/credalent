// A support request and its conversation (AIV-P2-184, ADR-028): what it holds, what a caller may send, and the order
// its status moves in. Pure.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { addSupportMinutes } from './clock.ts';

export const SUBJECTS = ['broken', 'question', 'account', 'idea'] as const;
export type Subject = (typeof SUBJECTS)[number];
export const STUCK = ['stuck', 'slow', 'no_hurry'] as const;
export type Stuck = (typeof STUCK)[number];
export const STATUSES = ['received', 'working', 'fixed', 'closed'] as const;
export type Status = (typeof STATUSES)[number];
export const RATINGS = ['poor', 'fine', 'great'] as const;
export type Rating = (typeof RATINGS)[number];
/** A member's reply, the team's reply, or a note only the team reads. */
export const MESSAGE_KINDS = ['member', 'team', 'note'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** Support time to the first answer (ADR-028 point 10): 1 hour, 4 hours, one support day. */
export const ANSWER_MINUTES: Record<Stuck, number> = { stuck: 60, slow: 240, no_hurry: 540 };
export const dueAt = (stuck: Stuck, from: Date) => addSupportMinutes(from, ANSWER_MINUTES[stuck]);

export const requestNumber = (n: number) => `CR-${n}`;

const UUID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

/**
 * The only context sent with a request (ADR-028 point 5); any other field, and a page with a query or an id (it could be
 * a candidate's, point 7), is refused.
 */
export const contextSchema = z
  .object({
    page: z
      .string()
      .max(200)
      .regex(/^\/[^?#\s]*$/)
      .refine((page) => !UUID.test(page)),
    browser: z.string().max(300),
    time: z.iso.datetime(),
    errorReference: z.string().regex(/^[\w-]{1,64}$/),
    jobId: z.uuid(),
  })
  .partial()
  .strict();
export type Context = z.infer<typeof contextSchema>;

const text = z.string().trim().min(1).max(5000);
const requestFields = {
  requestKey: z.uuid(),
  subject: z.enum(SUBJECTS),
  title: z.string().trim().min(1).max(200),
  text,
  stuck: z.enum(STUCK),
};
export const createSchema = z.object({ ...requestFields, context: contextSchema.default({}) }).strict();
export const createForCustomerSchema = z
  .object({ ...requestFields, workspaceId: z.uuid(), memberUserId: z.uuid() })
  .strict();
export const messageSchema = z.object({ key: z.uuid(), text }).strict();
export const teamReplySchema = messageSchema.extend({ solve: z.boolean() });
/** A platform row the team writes once and reuses. The id is the caller's, so a repeated save is one answer. */
export const savedAnswerSchema = z.object({ id: z.uuid(), title: z.string().trim().min(1).max(100), text }).strict();
export type SavedAnswer = z.infer<typeof savedAnswerSchema>;
// A known problem (AIV-P2-189): a platform row whose words every member reads, so they name nobody. The id is the
// caller's, so a repeated "open" is one problem.
export const PROBLEM_STATUSES = ['open', 'fixed'] as const;
export type ProblemStatus = (typeof PROBLEM_STATUSES)[number];
export const problemSchema = z
  .object({
    id: z.uuid(),
    title: z.string().trim().min(1).max(100),
    text: z.string().trim().min(1).max(500),
    subject: z.enum(SUBJECTS),
  })
  .strict();
export type Problem = z.infer<typeof problemSchema> & { status: ProblemStatus; startedAt: Date };
/** One answer for the requests the operator was shown in the preview, and no others. */
// shortcut: at most 200 requests an answer, sent one after another in one call; queue it in the worker if a problem grows past that.
export const problemAnswerSchema = z.object({ text, requestIds: z.array(z.uuid()).min(1).max(200) }).strict();

/** The same answer to the same problem has one message key, so no request gets it twice, whoever sends it again. */
export function problemAnswerKey(problemId: string, answer: string): string {
  const hex = createHash('sha256').update(`${problemId}\n${answer}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export const ratingSchema = z.enum(RATINGS);
export const pageSchema = z.number().int().min(1).default(1);
export const PAGE_SIZE = 10;

export const QUEUE_FILTERS = ['all', 'new', 'mine', 'waiting', 'solved'] as const;
export type QueueFilter = (typeof QUEUE_FILTERS)[number];

/** What can happen to a request. `solved` and `not_yet` are the asker's answers to "Is it solved?". */
export type Event = 'member_reply' | 'team_reply' | 'note' | 'team_solve' | 'solved' | 'not_yet' | 'close';

export type SupportErrorCode =
  | 'not_found'
  | 'invalid_input'
  | 'closed'
  | 'not_fixed'
  | 'not_closed'
  | 'not_a_member'
  | 'not_in_problem'
  | 'problem_fixed';

/** A refused request. The message is the code only, never the refused value (AGENTS.md 1.2). */
export class SupportError extends Error {
  readonly code: SupportErrorCode;
  constructor(code: SupportErrorCode) {
    super(code);
    this.name = 'SupportError';
    this.code = code;
  }
}

/** `schema.parse`, refusing with a `SupportError` that carries nothing the caller typed. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new SupportError('invalid_input');
  return result.data;
}

type Standing = { status: Status; waiting: boolean };

/**
 * Where `event` leaves a request (status moves received, working, fixed, closed; a fixed one can reopen to working).
 * Null when nothing changes because it already happened; throws when the event may not happen now.
 */
export function move({ status, waiting }: Standing, event: Event): Standing | null {
  if (status === 'closed') {
    if (event === 'solved' || event === 'close') return null;
    throw new SupportError('closed');
  }
  switch (event) {
    case 'member_reply':
      return { status: status === 'received' ? 'received' : 'working', waiting: false };
    case 'team_reply':
      return { status: 'working', waiting: true };
    case 'note':
      return { status, waiting };
    case 'team_solve':
      return { status: 'fixed', waiting: false };
    case 'solved':
      if (status !== 'fixed') throw new SupportError('not_fixed');
      return { status: 'closed', waiting: false };
    case 'not_yet':
      if (status === 'working') return null;
      if (status !== 'fixed') throw new SupportError('not_fixed');
      return { status: 'working', waiting: false };
    case 'close':
      return { status: 'closed', waiting: false };
  }
}

/** Whose request it is: a workspace's member asked, or a candidate from their account (AIV-P2-194). */
export type Owner = { workspaceId: string } | { accountId: string };

export type SupportRequest = {
  id: string;
  /** Null on a candidate's question. */
  workspaceId: string | null;
  /** "CR-2041". */
  number: string;
  /** Null on a candidate's question: the console is never told who asked (ADR-028 point 3). */
  askerUserId: string | null;
  /** On a candidate's question only: the end of an opaque id, "Candidate, ending …551". */
  candidate: { ending: string } | null;
  subject: Subject;
  /** Null once the asker or an admin removed the request's text. */
  title: string | null;
  text: string | null;
  stuck: Stuck;
  status: Status;
  waiting: boolean;
  assigneeUserId: string | null;
  /** The known problem it is part of. */
  problemId: string | null;
  dueAt: Date;
  firstAnsweredAt: Date | null;
  rating: Rating | null;
  context: Context;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
  /** When a fixed request closes by itself, if nobody says "Not yet"; null in any other status. */
  closesAt: Date | null;
};

/** Days a fixed request waits for an answer before it closes by itself (ADR-028 point 7). */
export const FIXED_FOR_DAYS = 14;

export type SupportMessage = {
  id: string;
  kind: MessageKind;
  /** The member's or, for `team` and `note`, the operator's user id. */
  authorUserId: string;
  /** Null once removed: it reads "Removed". */
  text: string | null;
  createdAt: Date;
};

/** What a candidate writes (AIV-P2-194): the text only; the rest is fixed. */
export const questionSchema = z.object({ requestKey: z.uuid(), text }).strict();
/** A candidate's questions in any 24 hours; the next is refused until the oldest of them is a day old. */
export const QUESTIONS_PER_DAY = 3;
