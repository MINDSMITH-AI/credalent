// The console's support list and request page (AIV-P2-187, AIV-P2-188). Pure: no React, no I/O (ADR-003). The URL
// holds a filter, a page number and opaque ids only, never a name or a title (AGENTS.md 1.2).
import {
  ANSWER_MINUTES,
  createForCustomerSchema,
  problemAnswerSchema,
  problemSchema,
  QUEUE_FILTERS,
  type Context,
  type MessageKind,
  type ProblemStatus,
  type Refused,
  type QueueFilter,
  type Rating,
  type SavedAnswer,
  type Status,
  type Stuck,
  type Subject,
  type SupportErrorCode,
} from '@credalent/support';
import { z } from 'zod';
import type { SupportAccessPanel } from './supportAccess.ts';

export type { SavedAnswer };

/** A person on the platform team and how many open requests they hold; the least busy first. */
export type TeamMember = { id: string; name: string; open: number };

export const byLoad = (a: TeamMember, b: TeamMember) => a.open - b.open || a.name.localeCompare(b.name);

export type SupportRow = {
  id: string;
  number: string;
  /** Null once the asker or an admin removed the request's text. */
  title: string | null;
  asker: string | null;
  company: string | null;
  /** The last characters of a candidate's account id, all the console knows of them; null for a member's request. */
  candidate: string | null;
  subject: Subject;
  stuck: Stuck;
  status: Status;
  waiting: boolean;
  /** Support minutes to the first answer, negative once late; null once answered. */
  minutesLeft: number | null;
  assigneeUserId: string | null;
  assigneeName: string | null;
};

export type SupportFigures = {
  answeredOnTime: { met: number; of: number } | null;
  firstAnswerMinutes: number | null;
  solvedInOneReply: { count: number; of: number } | null;
  ratings: Record<Rating, number> | null;
};

/** A known problem (AIV-P2-189). Its words are what every member reads. */
export type SupportProblem = {
  id: string;
  title: string;
  text: string;
  status: ProblemStatus;
  startedAt: Date;
  /** Its requests not closed: the N of "Answer all N". */
  openRequests: number;
  /** Workspaces with followers still to tell. */
  pendingWorkspaces: number;
};
export type SupportProblemDetail = SupportProblem & {
  requests: Pick<SupportRow, 'id' | 'number' | 'title' | 'company' | 'candidate' | 'status'>[];
};

export type SupportQueue = {
  filter: QueueFilter;
  page: number;
  total: number;
  pageSize: number;
  counts: Record<QueueFilter, number>;
  rows: SupportRow[];
  team: TeamMember[];
  me: string;
  figures: SupportFigures;
  problems: SupportProblem[];
};

export type SupportConversationMessage = {
  id: string;
  kind: MessageKind;
  author: string | null;
  /** Null once removed: it reads "Removed". */
  text: string | null;
  createdAt: Date;
};

export type SupportDetail = SupportRow & {
  askerText: string | null;
  createdAt: Date;
  context: Context;
  messages: SupportConversationMessage[];
  team: TeamMember[];
  me: string;
  /** The problem it is part of, while that is current. */
  /** Support access to the request's workspace (AIV-P5-060); null for a candidate's, or a role that may not ask. */
  access: SupportAccessPanel | null;
  problem: SupportProblem | null;
  openProblems: { id: string; title: string }[];
  /** Null for a candidate's question, which belongs to no workspace. */
  facts: {
    company: string | null;
    /** Undefined when it may not be shown: the operator's role does not see plans, or the pilot runs. */
    plan: string | null | undefined;
    trialEndsOn: string | null;
    members: number | null;
    requestsThisMonth: number;
    lastRating: Rating | null;
  } | null;
};

export const queueParamsSchema = z.object({
  filter: z.enum(QUEUE_FILTERS).catch('all'),
  page: z.coerce.number().int().min(1).catch(1),
});

/** `base`: the console's list, or one company's Support tab. */
export const supportHref = (filter: QueueFilter, page = 1, base = '/ops/support') => {
  const query = new URLSearchParams();
  if (filter !== 'all') query.set('filter', filter);
  if (page > 1) query.set('page', String(page));
  return `${base}${query.size ? `?${query}` : ''}`;
};
export const requestHref = (id: string) => `/ops/support/${id}` as const;

/** How much of the answer time has gone, 0 to 100, for the row's bar. */
export const answerUsed = (stuck: Stuck, minutesLeft: number) =>
  Math.round(Math.min(1, Math.max(0, 1 - minutesLeft / ANSWER_MINUTES[stuck])) * 100);

/** Minutes as hours and minutes, without the sign. */
export const hoursAndMinutes = (minutes: number) => ({
  hours: Math.floor(Math.abs(minutes) / 60),
  minutes: Math.abs(minutes) % 60,
});

export const assignSchema = z.object({ requestId: z.uuid(), assigneeUserId: z.uuid() });
export const customerRequestSchema = createForCustomerSchema
  .omit({ memberUserId: true })
  .extend({ memberEmail: z.email().max(254) });
export type CustomerRequest = z.infer<typeof customerRequestSchema>;

export const problemInputSchema = problemSchema;
export type ProblemInput = z.infer<typeof problemSchema>;
export const groupSchema = z.object({ requestId: z.uuid(), problemId: z.uuid().nullable() });
export const answerProblemSchema = problemAnswerSchema.extend({ problemId: z.uuid() });
export type AnswerProblemInput = z.infer<typeof answerProblemSchema>;

export const problemHref = (id: string) => `/ops/support/problems/${id}` as const;

/** "Emails are slow" reads "emails are slow" after a colon; a name such as "GitHub" keeps its capital. */
export const afterColon = (title: string) =>
  /^\p{Lu}\p{Ll}*(\s|$)/u.test(title) ? title.charAt(0).toLowerCase() + title.slice(1) : title;

/** A refusal the screen explains; anything else is `failed`. */
export type SupportFailure = SupportErrorCode | 'not_operator' | 'failed';
export type SupportResult = { error?: SupportFailure };
export type AnswerResult = SupportResult & { answered?: number; refused?: Refused[] };

export type ProblemFormView = {
  open: boolean;
  form: ProblemInput | null;
  error: SupportFailure | null;
  pending: boolean;
  saved: boolean;
  onOpenChange(open: boolean): void;
  onChange(patch: Partial<ProblemInput>): void;
  onSubmit(): void;
};
export type GroupView = {
  choice: string;
  error: SupportFailure | null;
  pending: boolean;
  onChoice(problemId: string): void;
  onAdd(): void;
  onRemove(): void;
};
export type ProblemView = {
  answer: string;
  answerOpen: boolean;
  fixOpen: boolean;
  /** What the last "answer all" did. */
  result: { answered: number; refused: Refused[] } | null;
  error: SupportFailure | null;
  onAnswerChange(text: string): void;
  onAnswerOpenChange(open: boolean): void;
  onFixOpenChange(open: boolean): void;
  onAnswer(): Promise<boolean | void>;
  onFix(): Promise<void>;
};

// What the controllers hand the components (ADR-003: a component takes these as props).

/** Why "Take it" changed nothing: somebody else has it (their name), or a failure. */
export type TakeNotice = { takenBy: string | null } | { error: SupportFailure } | null;
export type AssignTarget = { id: string; number: string; assigneeUserId: string | null };
export type AssignView = {
  target: AssignTarget | null;
  assignee: string;
  error: SupportFailure | null;
  pending: boolean;
  onClose(): void;
  onAssigneeChange(userId: string): void;
  onConfirm(): void;
};
export type SavedAnswersView = {
  open: boolean;
  form: SavedAnswer;
  page: number;
  error: SupportFailure | null;
  pending: boolean;
  onOpenChange(open: boolean): void;
  onPage(page: number): void;
  onFormChange(form: SavedAnswer): void;
  onEdit(answer: SavedAnswer): void;
  onCancelEdit(): void;
  onSave(): void;
  onRemove(id: string): void;
};
export type NewRequestView = {
  open: boolean;
  form: CustomerRequest | null;
  workspaces: { id: string; name: string }[] | null;
  error: SupportFailure | null;
  pending: boolean;
  /** The company is chosen already and cannot be changed (a company's Support tab). */
  fixed: boolean;
  onOpenChange(open: boolean): void;
  onChange(patch: Partial<CustomerRequest>): void;
  onSubmit(): void;
};
export type ReplyMode = 'reply' | 'note';
export type ReplyView = {
  /** Send was pressed on an empty box. */
  missing: boolean;
  mode: ReplyMode;
  text: string;
  error: SupportFailure | null;
  pending: boolean;
  answersOpen: boolean;
  onAnswersOpenChange(open: boolean): void;
  onModeChange(mode: string): void;
  onTextChange(text: string): void;
  onPickAnswer(answer: string): void;
  onSend(solve: boolean): void;
  onNote(): void;
};
export type SolveView = { open: boolean; onOpenChange(open: boolean): void; onConfirm(): Promise<void> };
