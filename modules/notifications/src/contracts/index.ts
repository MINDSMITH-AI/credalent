// The only public surface of @credalent/notifications (ADR-002): the one place that sends email.
import type { Tx } from '@credalent/db';
import type { EventDefinition } from '@credalent/db/outbox';
import type { WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import type { PrepareEmailInput, QueueEmailInput, RemindedTemplate } from '../application/emails.ts';
import { TEMPLATES, type Sender, type TemplateData, type TemplateName } from '../domain/email.ts';
import type { MessageStatus } from '../domain/email.ts';
import type { NotificationKind, NotificationSubject } from '../domain/inbox.ts';
import type { Choices, MemberTemplate } from '../domain/choices.ts';
import type { Target } from '../domain/broadcast.ts';

export { credalentSender, EmailError, INTERVIEW_MINUTES, resultsText } from '../domain/email.ts';
export { tomorrowMorning } from '../domain/schedule.ts';
export {
  AUDIENCE_ROLES,
  BODY_MAX,
  BroadcastError,
  BUTTON_MAX,
  composeSchema,
  isLive,
  rolesReached,
  SCOPES,
  SECOND_PERSON_OVER,
  CANDIDATES_OPEN,
  SMALL_AUDIENCE,
  targetsFor,
  sendTime,
  statusOf,
  TARGET_KEYS,
  TARGETS,
  TITLE_MAX,
} from '../domain/broadcast.ts';
export type {
  AudienceRole,
  BroadcastErrorCode,
  BroadcastStatus,
  ComposeInput,
  Scope,
  Target,
} from '../domain/broadcast.ts';
export {
  fillWords,
  RULE_GROUPS,
  RULE_KEYS,
  ruleAt,
  ruleChangeSchema,
  RuleError,
  WORDS_MAX,
  wordsProblem,
} from '../domain/rules.ts';
export type { RuleErrorCode, RuleGroup, RuleKey, WordsProblem } from '../domain/rules.ts';
export type {
  EmailErrorCode,
  MessageStatus,
  PackResultsData,
  Sender,
  TemplateData,
  TemplateName,
} from '../domain/email.ts';
export type { PrepareEmailInput, QueueEmailInput, RemindedTemplate } from '../application/emails.ts';

/** Written with the queued row and sent to the `notifications` queue; the worker sends the email. Ids only. */
export const EmailQueuedV1 = {
  type: 'EmailQueued.v1',
  payload: z.strictObject({ messageId: z.uuid() }),
} satisfies EventDefinition<{ messageId: string }>;

/**
 * An email that never reached its recipient (AIV-P1-170): written to `notifications.outbox` in the transaction that marks
 * its row `failed` (ACS refused it for good) or `bounced`/`failed` (a delivery report). Opaque ids and fixed enums only:
 * never an address, a subject or the provider's text (AGENTS.md 1.2). `causedBy` is the action that queued it, so the
 * module that caused it can say so on its own record.
 */
export const EmailNotDeliveredV1 = {
  type: 'EmailNotDelivered.v1',
  payload: z.strictObject({
    messageId: z.uuid(),
    causedBy: z.uuid(),
    template: z.enum(Object.keys(TEMPLATES) as [TemplateName, ...TemplateName[]]),
    status: z.enum(['failed', 'bounced']),
  }),
} satisfies EventDefinition<EmailNotDelivered>;
export type EmailNotDelivered = {
  messageId: string;
  causedBy: string;
  template: TemplateName;
  status: 'failed' | 'bounced';
};

export interface NotificationsContract {
  /**
   * Queues an email in the caller's workspace transaction (a module's confirmed action): validates `data` against
   * the template's schema, renders it, seals the addresses and bodies on a `notifications.message` row and writes
   * EmailQueued.v1. Replies go to `sender.email`. Throws `EmailError` (`no_cause`, `invalid_data` naming the fields,
   * `unknown_template`, `invalid_address`) before writing anything.
   */
  queueEmail<T extends TemplateName>(
    ctx: { tx: Tx; workspaceId: string },
    input: QueueEmailInput<T>,
  ): Promise<{ messageId: string }>;
  /**
   * One email for many people, each with a link token that does not exist yet (AIV-P2-211): rendered and branded as
   * `queueEmail` does and returned sealed, with nothing written. The worker queues each copy (`createPreparedQueue`),
   * as it renders no email itself.
   */
  prepareEmail<T extends TemplateName>(
    ctx: { tx: Tx; workspaceId: string },
    input: PrepareEmailInput<T>,
  ): Promise<string>;
  /**
   * An evidence request (`causedBy`) went to another member (AIV-P2-213): the reminders sealed with its email are written
   * again as `sender`'s and replies to them go there. Sends and queues nothing; nothing happens with no such email.
   */
  handOverRequestEmail(
    ctx: { tx: Tx; workspaceId: string },
    input: { causedBy: string; sender: Sender },
  ): Promise<void>;
  /**
   * `queueEmail` for an email to a member about their own work, as they chose to be told (AIV-P2-182): nothing is queued
   * where their email choice for its subject is off or their one 09:00 email carries it, and in their quiet time it
   * waits for the next work-day 09:00, unless that is less than four hours before `latest` or later. Membership, the
   * job grant and the email choice are read again when it goes. Whether it was queued.
   */
  queueMemberEmail<T extends MemberTemplate>(
    ctx: { tx: Tx; workspaceId: string },
    userId: string,
    input: QueueEmailInput<T> & { jobId: string; latest?: Date },
  ): Promise<boolean>;
  /** The one member email about the workspace itself, so it names no job (support access, AIV-P5-060). */
  queueMemberEmail(
    ctx: { tx: Tx; workspaceId: string },
    userId: string,
    input: QueueEmailInput<'support-access-request'> & { latest?: Date },
  ): Promise<boolean>;
  /**
   * The signed "Ask us to delete your data" link for a candidate's email (AIV-P2-090): `<origin>/l/delete/<token>`,
   * the token an HMAC over the opaque workspace and candidate ids. Pass it as the template's `deleteUrl`.
   */
  deleteUrl(workspaceId: string, candidateId: string): string;
  /**
   * The plain text of the email `data` would make (AIV-P1-307): validated and rendered as `queueEmail` does, but queued,
   * sealed and sent never, so a person can copy it where Credalent sends no email. Throws `EmailError` `invalid_data`
   * or `unknown_template` as `queueEmail` does. Times are in the zone of `ctx`'s workspace (AIV-P1-449). The text holds
   * what the email's links hold: the caller never logs it.
   */
  renderText<T extends TemplateName>(
    ctx: { tx: Tx; workspaceId: string },
    template: T,
    data: TemplateData[T],
    sender: Sender,
  ): Promise<string>;
  /**
   * The email `data` would make, as its recipient would get it (AIV-P1-551): subject, HTML and plain text, branded with
   * the caller's workspace read in its transaction, as `queueEmail` renders it, but queued, sealed and sent never: the
   * preview a person sees before confirming a send. Throws `EmailError` as `renderText` does. It holds what the email
   * holds: the caller never logs it.
   */
  previewEmail<T extends TemplateName>(
    ctx: { tx: Tx; workspaceId: string },
    template: T,
    data: TemplateData[T],
    sender: Sender,
  ): Promise<{ subject: string; html: string; text: string }>;
  /**
   * Whether `causedBy` already queued an email to this address, in the caller's transaction (AIV-P1-306): a repeated
   * confirm of one send skips who already has it. `message_pack_results_key` holds the rule for results emails.
   */
  hasQueued(ctx: { tx: Tx; workspaceId: string }, causedBy: string, to: string): Promise<boolean>;
  /**
   * Takes back every email `causedBy` queued that has not left yet (AIV-P1-268, a shortlist's "Undo send"), in the
   * caller's transaction: each is marked `cancelled` and the worker never sends it. False, cancelling nothing, when one
   * of them was already sent, so the caller can refuse the undo. With `template`, only that email, and what of it still
   * waits is cancelled whatever went before.
   */
  cancelQueued(ctx: { tx: Tx; workspaceId: string }, causedBy: string, template?: TemplateName): Promise<boolean>;
  /**
   * A recruiter's "Cancel" on one email about a candidate's application that has not gone yet (AIV-P2-075), in the
   * request's transaction: authorised on the email's job (`candidate.message`), marked `cancelled` and audited
   * (`candidate.email_cancelled`) last. True when it is cancelled, false when it has already gone. Throws `EmailError`
   * `not_found`, or `ForbiddenError`. Needs the composition's `cancel` config; without it, it throws.
   */
  cancelScheduled(ctx: WorkspaceContext, messageId: string): Promise<boolean>;
}

/**
 * The worker's evidence-request reminders (AIV-P1-040), shortlist reminders (`template: 'pack-shared'`, AIV-P1-268) and
 * overdue-scorecard reminders (`template: 'interview-scheduled'`, AIV-P2-008), built by `createReminderQueue` in the composition: queues the
 * reminder sealed with the request's email (AIV-P1-039) in the caller's workspace transaction, to the address that
 * email went to. Null, queuing nothing, when that email was never queued, failed or bounced, or predates reminders.
 */
export interface ReminderQueue {
  queueReminder(
    ctx: { tx: Tx; workspaceId: string },
    input: {
      causedBy: string;
      last: boolean;
      template?: RemindedTemplate;
      /** The member an overdue-scorecard reminder goes to: it follows their choices (AIV-P2-182). */
      userId?: string;
      /** With `userId`: when what it chases fell due. */
      dueAt?: Date;
      /** With `userId`: the job, checked again when it goes, and the interview whose notification it speaks for. */
      jobId?: string;
      refId?: string;
    },
  ): Promise<{ messageId: string } | null>;
}

export type { Choices, ChoiceSubject, MemberTemplate } from '../domain/choices.ts';
export { NOTIFICATION_KINDS, SUBJECT_NAMES } from '../domain/inbox.ts';
export type { NotificationKind, NotificationSubject } from '../domain/inbox.ts';

/** One in-app notification (AIV-P2-179): ids and a count only; its words are built when it is read (ADR-028 point 5). */
export type InboxNotification = {
  id: string;
  kind: NotificationKind;
  subject: NotificationSubject;
  /** How many events it stands for. */
  count: number;
  jobId: string | null;
  /** Null when it stands for more than one person. */
  candidateId: string | null;
  /** The one record it is about (an interview), when it is about one. */
  refId: string | null;
  createdAt: Date;
  updatedAt: Date;
  seenAt: Date | null;
  /** When its work was done elsewhere; it no longer counts. */
  closedAt: Date | null;
  /** An operator's wording for this rule (AIV-P2-192), in place of the app's title. */
  words?: string | null;
  /** An operator's hand-written message (AIV-P2-190): its own words and where its button leads. */
  message?: { title: string; body: string; button: string; target: Target } | null;
};

export type NotificationTab = 'all' | 'needs_you' | 'good_to_know';

/**
 * The member's own notifications, for the bell (AIV-P2-180) and the page (AIV-P2-181). Every method takes the request's
 * context, reads only `ctx.userId`'s rows, and checks the role and job grant again. A write to a row that is not the
 * caller's, or that they may no longer see, throws `ForbiddenError` (HTTP 403).
 */
export interface NotificationFeed {
  /** Newest first, 10 a page from 1, with the tab's total. Cleared rows are not listed. */
  list(
    ctx: WorkspaceContext,
    input?: { tab?: NotificationTab; page?: number },
  ): Promise<{ rows: InboxNotification[]; total: number }>;
  /** The bell's number: open "needs you" and "act now" rows. */
  count(ctx: WorkspaceContext): Promise<number>;
  /** The member used the row's button; `dismissed` only says they saw it. */
  markSeen(ctx: WorkspaceContext, id: string, how?: { dismissed?: boolean }): Promise<void>;
  /** The "act now" message from Credalent the member has not read and nobody has ended, for the banner. */
  banner(ctx: WorkspaceContext): Promise<InboxNotification | null>;
  markAllSeen(ctx: WorkspaceContext): Promise<void>;
  clear(ctx: WorkspaceContext, id: string): Promise<void>;
  undoClear(ctx: WorkspaceContext, id: string): Promise<void>;
  /** The member's own choices (AIV-P2-182); the defaults until they change one. */
  choices(ctx: WorkspaceContext): Promise<Choices>;
  /** Saves all of the member's own choices; saving the same ones again changes nothing. */
  saveChoices(ctx: WorkspaceContext, choices: Choices): Promise<void>;
}

/** The send log as numbers, for the operator console's System health (AIV-P5-023). */
/** `stuck`: how many of them were due before `dueBefore` and are still queued or sending. */
export type EmailCount = { template: string; status: MessageStatus; count: number; stuck: number };
export type EmailDeliveryCounts = {
  countsFor(workspaceId: string, since: Date, dueBefore: Date): Promise<EmailCount[]>;
  countsForCredalent(since: Date, dueBefore: Date): Promise<EmailCount[]>;
};
