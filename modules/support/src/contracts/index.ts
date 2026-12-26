// The only public surface of @credalent/support (ADR-002): support requests and their conversation.
import type { consoleUseCases } from '../application/console.ts';
import type { memberUseCases } from '../application/member.ts';

export {
  ANSWER_MINUTES,
  contextSchema,
  createForCustomerSchema,
  createSchema,
  MESSAGE_KINDS,
  messageSchema,
  PAGE_SIZE,
  problemAnswerSchema,
  problemSchema,
  QUEUE_FILTERS,
  RATINGS,
  savedAnswerSchema,
  STATUSES,
  STUCK,
  SUBJECTS,
  SupportError,
  teamReplySchema,
} from '../domain/request.ts';
export type {
  Context,
  MessageKind,
  Problem,
  ProblemStatus,
  QueueFilter,
  Rating,
  SavedAnswer,
  Status,
  Stuck,
  Subject,
  SupportErrorCode,
  SupportMessage,
  SupportRequest,
} from '../domain/request.ts';
export { supportMinutesLeft } from '../domain/clock.ts';
export type { ProblemFixed, Refused, TeamReply } from '../application/console.ts';

/** A member's own requests (an admin: also the workspace's). Anyone else reads `SupportError('not_found')`. */
export type SupportContract = ReturnType<typeof memberUseCases>;

/** The operator team's side, for code behind `platformOperator()` only. User ids in and out; names are the caller's. */
export type SupportConsole = ReturnType<typeof consoleUseCases>;

export type { RequestFact } from '../domain/figures.ts';
