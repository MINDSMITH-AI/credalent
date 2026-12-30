import type {
  Context,
  MessageKind,
  Owner,
  QueueFilter,
  Rating,
  Status,
  Stuck,
  Subject,
  SupportMessage,
  SupportRequest,
} from '../domain/request.ts';
import type { FigureRow, RequestFact } from '../domain/figures.ts';
import type { Problem, SavedAnswer } from '../domain/request.ts';

export type NewRequest = {
  id: string;
  askerUserId: string;
  requestKey: string;
  subject: Subject;
  title: string;
  text: string;
  stuck: Stuck;
  context: Context;
  dueAt: Date;
  createdAt: Date;
};

export type RequestPatch = {
  /** The request goes to another member (AIV-P2-213). */
  askerUserId?: string;
  status?: Status;
  waiting?: boolean;
  assigneeUserId?: string;
  /** Null takes it out of its problem. */
  problemId?: string | null;
  firstAnsweredAt?: Date;
  closedAt?: Date;
  rating?: Rating;
  ratedAt?: Date;
  /** The request's own title and text are removed together. */
  textRemovedAt?: Date;
  teamReply?: true;
  /** The asker's "latest change"; left alone by what they do not see. */
  updatedAt?: Date;
};

export type NewMessage = {
  id: string;
  requestId: string;
  kind: MessageKind;
  authorUserId: string;
  key: string;
  text: string;
  createdAt: Date;
};

/**
 * One workspace's requests in one transaction, under its row-level security. Every write of a request also writes its
 * row of the platform index, in the same transaction (ADR-028 point 3).
 */
export type Store = {
  /** Null when this asker already used the request key. */
  insert(values: NewRequest): Promise<SupportRequest | null>;
  findByKey(askerUserId: string, requestKey: string): Promise<SupportRequest | null>;
  /** `lock` holds the row until commit, so two writers take turns. */
  find(requestId: string, lock?: 'lock'): Promise<SupportRequest | null>;
  update(requestId: string, patch: RequestPatch): Promise<SupportRequest>;
  /** Sets the assignee only while there is none; null when somebody has it. */
  take(requestId: string, operatorId: string): Promise<SupportRequest | null>;
  /** Closes it only if it is still "fixed" since before `fixedBefore`; false otherwise. */
  closeFixed(requestId: string, fixedBefore: Date, at: Date): Promise<boolean>;
  /** The asker's requests, or every one when no asker is named; latest change first. */
  list(askerUserId: string | null, page: number): Promise<{ requests: SupportRequest[]; total: number }>;
  /** The asker's requests that are not closed, oldest first (AIV-P2-213). */
  openOf(askerUserId: string): Promise<SupportRequest[]>;
  /** The owner's requests with this number or these words in the title, open ones first, then latest change. */
  search(number: number | null, words: string, limit: number): Promise<SupportRequest[]>;
  messages(requestId: string, audience: 'member' | 'team'): Promise<SupportMessage[]>;
  /** A null author finds the key whoever wrote it. */
  findMessage(requestId: string, authorUserId: string | null, key: string): Promise<string | null>;
  insertMessage(values: NewMessage): Promise<void>;
  /** Null when there is no such message a member may see; false when its text is already removed. */
  removeMessage(requestId: string, messageId: string, at: Date): Promise<boolean | null>;
  /** False when the request was already gone; its index row goes either way. */
  delete(requestId: string): Promise<boolean>;
  /** False when the member already follows it. */
  follow(problemId: string, userId: string, at: Date): Promise<boolean>;
  /** The problems this member follows. */
  followed(userId: string): Promise<string[]>;
  /** Removes and returns the workspace's followers of a problem: each is returned once, whoever asks again. */
  takeFollowers(problemId: string): Promise<string[]>;
};

/** Known problems: platform rows with no personal data, in the caller's transaction. */
export type ProblemStore = {
  /** False when the id is already a problem. */
  insert(problem: Omit<Problem, 'status'>): Promise<boolean>;
  /** `update` or `share` holds the row until commit, so nobody follows a problem while it is being marked fixed. */
  find(problemId: string, lock?: 'update' | 'share'): Promise<Problem | null>;
  /** The open ones, and fixed ones with followers still to tell; oldest first. */
  current(): Promise<(Problem & { pendingWorkspaces: number })[]>;
  fix(problemId: string, at: Date): Promise<void>;
  /** The workspaces with followers not told yet. */
  pending(problemId: string): Promise<string[]>;
};

/** The team's saved answers: a platform table with no personal data, in the caller's transaction. */
export type AnswerStore = {
  list(): Promise<SavedAnswer[]>;
  save(answer: SavedAnswer, at: Date): Promise<void>;
  /** False when there is none. */
  remove(id: string): Promise<boolean>;
};

export type IndexRow = { requestId: string; owner: Owner };

/** An open request in the index: whose turn, who has it and its times; nothing anyone typed. */
export type OpenRequest = {
  requestId: string;
  /** Null for a candidate's question. */
  workspaceId: string | null;
  /** Nobody has started on it (`received`). */
  fresh: boolean;
  assigneeUserId: string | null;
  createdAt: Date;
  dueAt: Date;
  firstAnsweredAt: Date | null;
  nearDueAt: Date;
};

/** The platform index: opaque ids, enums and times only, outside any workspace. */
export type Index = {
  ownerOf(requestId: string): Promise<Owner | null>;
  queue(
    filter: QueueFilter,
    operatorId: string,
    page: number,
    workspaceId?: string,
  ): Promise<{ rows: IndexRow[]; counts: Record<QueueFilter, number> }>;
  openByAssignee(): Promise<Record<string, number>>;
  /** Every workspace and candidate account that has a request, each once. */
  owners(): Promise<Owner[]>;
  /** Every open request as the operator bell counts it (AIV-P2-230), oldest first. */
  open(): Promise<OpenRequest[]>;
  /** The open requests one operator holds, oldest first. */
  heldBy(userId: string): Promise<IndexRow[]>;
  /** The requests of one problem, oldest first. */
  ofProblem(problemId: string): Promise<IndexRow[]>;
  /** Requests not closed, by problem id; a problem with none has no key. */
  problemCounts(): Promise<Record<string, number>>;
  today(since: Date): Promise<FigureRow[]>;
  /** Every request made since, oldest first. */
  since(from: Date): Promise<RequestFact[]>;
  workspaceFacts(workspaceId: string, since: Date): Promise<{ requestsThisMonth: number; lastRating: Rating | null }>;
  closedBefore(cutoff: Date): Promise<IndexRow[]>;
  fixedBefore(cutoff: Date): Promise<IndexRow[]>;
};
