// Builds the notifications module for an app (ADR-002: only apps and tests import this).
import type { AuditContract } from '@credalent/audit';
import type { Db, Tx } from '@credalent/db';
import { DbQueryError } from '@credalent/db/client';
import { withCandidateAccount, withWorkspace } from '@credalent/db/with-workspace';
import type { Handler } from '@credalent/db/consumer';
import { enqueue, type EventDefinition } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import { defaultLocale, defaultTimeZone } from '@credalent/i18n';
import { log } from '@credalent/observability';
import {
  ForbiddenError,
  type Branding,
  type HandOverHooks,
  type JobResource,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { and, count, desc, eq, gt, gte, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import {
  cancelScheduled,
  prepareEmail,
  queueEmail,
  queuePrepared,
  handOverRequestEmail,
  queueReminder,
  type ReminderPorts,
  renderOnly,
  renderText,
  sendQueued,
  END_UNSENT_AFTER_MS,
  stillDue,
  turnedOff,
  type MessageRow,
  type QueuePorts,
  type QueueEmailInput,
  type RecheckReads,
  type SealedEmail,
  type SendPorts,
} from './application/emails.ts';
import {
  addNotification,
  notificationFeed,
  recipientsOf,
  type NewNotification,
  type RecipientReads,
  type WaitingReads,
} from './application/inbox.ts';
import {
  EmailNotDeliveredV1,
  EmailQueuedV1,
  type EmailNotDelivered,
  type EmailDeliveryCounts,
  type MessageStatus,
  type NotificationFeed,
  type NotificationsContract,
  type ReminderQueue,
  type TemplateName,
} from './contracts/index.ts';
import {
  CREDALENT_OWN,
  credalentSender,
  SENT_WHILE_PAUSED,
  TEAM_EMAILS_PER_HOUR,
  type NeedsYouData,
  type OperatorBellData,
  type RoleFamilyRequestData,
} from './domain/email.ts';
import {
  daysBefore,
  KEPT_DAYS,
  noticeFor,
  type NotificationKind,
  pathOf,
  SCORECARD_DUE_DAYS,
  type Happened,
  type NotificationSubject,
} from './domain/inbox.ts';
import {
  emailsDue,
  inForce,
  memberEmailAt,
  MEMBER_EMAILS,
  SOON_MS,
  SPOKEN_BY,
  type MemberTemplate,
} from './domain/choices.ts';
import { broadcastConsole, broadcastSweep, ruleConsole, type BroadcastReads } from './application/broadcast.ts';
import { TARGETS } from './domain/broadcast.ts';
import { ruleOfEmail } from './domain/rules.ts';
import { morningOf } from './domain/schedule.ts';
import { forgetRecipients, readMessages, readRule } from './infrastructure/broadcastStore.ts';
import { notificationStore, readChoices } from './infrastructure/inboxStore.ts';
import { renderNeedsYou } from './infrastructure/templates/needsYou.ts';
import { renderOperatorBell } from './infrastructure/templates/operatorBell.ts';
import { candidateInbox, type CandidateInbox } from './application/candidate.ts';
import type { SwitchableSubject } from './domain/candidate.ts';
import { candidateStore } from './infrastructure/candidateStore.ts';
import { createAcsSender, type AcsConfig } from './infrastructure/acs.ts';
import { createDeleteLinks, createLogoLinks, fallbackDeleteLinkKeys } from './infrastructure/deleteLink.ts';
import { applyDeliveryReport, parseEventGrid, type NotDeliveredRow } from './infrastructure/deliveryReport.ts';
import {
  broadcast,
  candidateInboxIndex,
  candidateMute,
  inbox,
  message,
  notification,
  outbox,
} from './infrastructure/schema.ts';

import { createSealer } from './infrastructure/seal.ts';

export { candidateEvents, DEFAULT_CHOICES, SWITCHABLE } from './domain/candidate.ts';
export type { AnswerFacts, ApplicationFacts, CandidateSubject, SwitchableSubject } from './domain/candidate.ts';
export type { CandidateInbox, CandidateNotification } from './application/candidate.ts';
export { notificationsErasure as personErasure } from './infrastructure/erasure.ts';
export type { NewNotification, RecipientReads, WaitingReads } from './application/inbox.ts';
export { LIST_FILTERS, LIST_PAGE_SIZE } from './application/broadcast.ts';
export type { Broadcast, BroadcastReads, ListFilter, MemberRole, RuleView } from './application/broadcast.ts';

export { ReportTooEarly } from './infrastructure/deliveryReport.ts';
export type { RecheckReads } from './application/emails.ts';
/** Where a notification opens: the page's links and the email's one button. */
export { pathOf } from './domain/inbox.ts';
/** The public delete-data page's check of a link's token (AIV-P2-090, AIV-P1-408): the ids it was signed for, or null. */
export { createDeleteLinks, fallbackDeleteLinkKeys, type DeleteLinks } from './infrastructure/deleteLink.ts';
/** The public email-logo route's check of a token (AIV-P2-078): the workspace and logo file ids it was signed for, or null. */
export { createLogoLinks, type LogoLinks } from './infrastructure/deleteLink.ts';

/**
 * The reserved tenant of Credalent's own team-inbox mail (AIV-P5-014, ADR-022): the nil UUID, which no workspace has
 * (workspace ids are UUIDv7), so the tenant policy keeps these rows from every workspace and every workspace's from them.
 */
const CREDALENT_TENANT = '00000000-0000-0000-0000-000000000000';
const HOUR_MS = 3_600_000;

/**
 * A website visitor's email to Credalent's own team inbox `to` (AIV-P5-014, ADR-022), in its own transaction in the
 * reserved Credalent tenant, never a workspace: no workspace can read it, and it reads none. Replies go to the visitor;
 * its cause is the visitor's own send. `limited`, queuing nothing, once that address queued `TEAM_EMAILS_PER_HOUR` in
 * the last hour. `fromHash` is the HMAC of the visitor's address: the only form of it the caller may log. Throws
 * `EmailError` as `queueEmail` does. Here, not in the contract: it opens its own transaction on the pool.
 */
export type TeamInbox = {
  /**
   * "Send me a test" (AIV-P2-190): the email a message would make, to the pressing operator's own address only, from the
   * same reserved tenant as the team inbox. Here for the same reason: it opens its own transaction.
   */
  queueTestMessage(db: Db, input: { to: string; data: NeedsYouData }): Promise<void>;
  queueTeamEmail(
    db: Pick<Db, 'transaction'>,
    input: { to: string; data: RoleFamilyRequestData },
  ): Promise<{ messageId: string; fromHash: string } | { limited: true; fromHash: string }>;
};

/** The queue EmailQueued.v1 goes to (infra/modules/messaging.bicep). */
export const NOTIFICATIONS_QUEUE = 'notifications';

const insert: QueuePorts['insert'] = async (tx, row) => void (await tx.insert(message).values(row));
const mark: SendPorts['mark'] = async (tx, id, change, from) =>
  void (await tx
    .update(message)
    .set(change)
    .where(and(eq(message.id, id), from && inArray(message.status, from))));
const publishQueued: QueuePorts['publishQueued'] = (tx, row, notBefore) =>
  enqueue(tx, outbox, EmailQueuedV1, {
    workspaceId: row.workspaceId,
    payload: { messageId: row.id },
    dedupeKey: `email:${row.id}`,
    occurredAt: row.createdAt,
    ...(notBefore && { notBefore }),
  });

/**
 * `cancelQueued`: the rows are locked first, so a send that is claiming its row finishes that before this reads; a row
 * already `sending` is out of ACS's hands and counts as sent (AIV-P1-422).
 */
async function cancelQueued(
  ctx: { tx: Tx; workspaceId: string },
  causedBy: string,
  template?: TemplateName,
): Promise<boolean> {
  const mine = and(
    eq(message.workspaceId, ctx.workspaceId),
    eq(message.causedBy, causedBy),
    template && eq(message.template, template),
  );
  const rows = await ctx.tx.select({ status: message.status }).from(message).where(mine).for('update');
  const gone = rows.some((r) => r.status === 'sent' || r.status === 'sending' || r.status === 'bounced');
  // All or nothing for a whole send (an undo); one named email is taken back even when an earlier one for this cause
  // went (a guide sent again after a return keeps its version id).
  if (gone && !template) return false;
  await ctx.tx
    .update(message)
    .set({ status: 'cancelled' })
    .where(and(mine, eq(message.status, 'queued')));
  return !gone;
}

/**
 * The send log's status per message id, in the caller's workspace transaction (AIV-P1-306): the pack page's "Not
 * delivered". Opens nothing sealed, so it works where sending is off too. Not authorised itself: pass only ids read from
 * a record the member may see.
 */
export async function messageStatuses(
  ctx: { tx: Tx; workspaceId: string },
  ids: string[],
): Promise<Map<string, MessageStatus>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx
    .select({ id: message.id, status: message.status })
    .from(message)
    .where(and(eq(message.workspaceId, ctx.workspaceId), inArray(message.id, ids)));
  return new Map(rows.map((r) => [r.id, r.status]));
}

/**
 * The status of the `template` email each cause queued, in the caller's workspace transaction (AIV-P1-312: the scorecard
 * reminder, one per interview). Opens nothing sealed. Not authorised itself, as `messageStatuses`.
 */
export async function statusesByCause(
  ctx: { tx: Tx; workspaceId: string },
  template: TemplateName,
  causes: string[],
): Promise<Map<string, MessageStatus>> {
  if (causes.length === 0) return new Map();
  const rows = await ctx.tx
    .select({ causedBy: message.causedBy, status: message.status })
    .from(message)
    .where(
      and(eq(message.workspaceId, ctx.workspaceId), eq(message.template, template), inArray(message.causedBy, causes)),
    );
  return new Map(rows.map((r) => [r.causedBy, r.status]));
}

/** One email on a candidate's timeline: which template, when it was queued and where it stands; never its content. */
export type CandidateEmail = {
  messageId: string;
  template: TemplateName;
  /** The job it was about; null on a row written without one. */
  jobId: string | null;
  at: Date;
  /** Never `held`: a held email (AIV-P2-163) went to no one, so no candidate's list holds it. */
  status: Exclude<MessageStatus, 'held'>;
  /** Not sent before this time: a scheduled send (AIV-P2-075); null for one sent at once. */
  sendAfter: Date | null;
};

const candidateEmail = {
  messageId: message.id,
  template: message.template,
  jobId: message.jobId,
  at: message.createdAt,
  status: message.status,
  sendAfter: message.sendAfter,
  candidateId: message.candidateId,
};
// The column holds only TEMPLATES' names: queueEmail refuses any other before writing.
const asEmail = (
  row: Omit<CandidateEmail, 'template' | 'status'> & { template: string; status: MessageStatus },
): CandidateEmail => ({
  messageId: row.messageId,
  template: row.template as TemplateName,
  jobId: row.jobId,
  at: row.at,
  // Both reads leave held rows out (`ne(message.status, 'held')`).
  status: row.status as CandidateEmail['status'],
  sendAfter: row.sendAfter,
});

/**
 * The emails queued to a candidate (AIV-P2-073: their timeline's "Emails"), newest first, by `message_candidate_idx`, in the caller's workspace
 * transaction. Opens nothing sealed. A copied email was never queued, so it is never here. Not authorised itself, as
 * `messageStatuses`: pass only a candidate the member may see.
 */
export async function emailsForCandidate(ctx: { tx: Tx; workspaceId: string }, candidateId: string) {
  const rows = await ctx.tx
    .select(candidateEmail)
    .from(message)
    // A held email (AIV-P2-163) was never sent to anyone: the candidate's timeline lists what went or will go.
    // SAFETY: mutation check: `ne(message.status, 'held')` removed -> "A link-sent request is reminded and then goes quiet (AIV-P2-163)" failed
    .where(
      and(eq(message.workspaceId, ctx.workspaceId), eq(message.candidateId, candidateId), ne(message.status, 'held')),
    )
    .orderBy(desc(message.createdAt));
  return rows.map(asEmail);
}

/**
 * The emails of `templates` one cause queued, by candidate (AIV-P2-073: each decision email's row on the Message
 * candidates page, so "Not delivered" shows on the person it failed for). Opens nothing sealed. Not authorised itself, as
 * `messageStatuses`.
 */
export async function emailsByCause(
  ctx: { tx: Tx; workspaceId: string },
  causedBy: string,
  templates: readonly TemplateName[],
): Promise<Map<string, CandidateEmail>> {
  const rows = await ctx.tx
    .select(candidateEmail)
    .from(message)
    .where(
      and(
        eq(message.workspaceId, ctx.workspaceId),
        eq(message.causedBy, causedBy),
        inArray(message.template, [...templates]),
        ne(message.status, 'held'),
      ),
    );
  return new Map(rows.flatMap((r) => (r.candidateId ? [[r.candidateId, asEmail(r)] as const] : [])));
}

/** EmailNotDelivered.v1 for a row just marked failed or bounced, in that transaction; once per message (AIV-P1-170). */
const publishNotDelivered = (now: () => Date) => (tx: Tx, row: NotDeliveredRow, status: 'failed' | 'bounced') =>
  enqueue(tx, outbox, EmailNotDeliveredV1, {
    workspaceId: row.workspaceId,
    payload: {
      messageId: row.id,
      causedBy: row.causedBy,
      template: row.template as EmailNotDelivered['template'],
      status,
    },
    dedupeKey: `not-delivered:${row.id}`,
    occurredAt: now(),
  });

/** The latest `template` email an action queued, in the workspace. */
const findRequestEmail: ReminderPorts['findRequestEmail'] = async (tx, workspaceId, causedBy, template) =>
  (
    await tx
      .select()
      .from(message)
      .where(and(eq(message.workspaceId, workspaceId), eq(message.causedBy, causedBy), eq(message.template, template)))
      .orderBy(desc(message.createdAt))
      .limit(1)
  )[0] as MessageRow | undefined;

/**
 * Where emails are queued (the web app, within a confirmed action's transaction). `encryptionKey` is the Key Vault
 * secret notifications-encryption-key (base64, 32 bytes); `origin` the web app's public URL; `synthetic` adds the
 * development band. `now` is the injected clock (AGENTS.md 3.9). `branding` reads the sending workspace's name,
 * accent and the logo an email may show (a PNG: the caller leaves out what mail clients cannot draw) in the queueing
 * transaction, through the workspaces contract (AIV-P2-078); without it every email draws the sender's workspace name,
 * the ink accent and the initials. `deleteLinkKeys` is DELETE_LINK_KEYS (AIV-P1-408), signing the delete-data links;
 * without it, a version-0 key derived from the column key (`fallbackDeleteLinkKeys`, never in the pilot or production).
 * `timeZone` reads the workspace's zone the same way (AIV-P1-449); without it times are in the default, Gulf time.
 */
export function createNotifications(config: {
  encryptionKey: string;
  deleteLinkKeys?: string;
  origin: string;
  synthetic: boolean;
  branding?: (ctx: { tx: Tx; workspaceId: string }) => Promise<Branding>;
  timeZone?: QueuePorts['timeZone'];
  /** NEEDS_YOU_SUMMARY: the worker sends the 09:00 summary here. Off, the default, its emails go one by one. */
  summary?: boolean;
  /** What "Cancel" on a scheduled email needs (AIV-P2-075): the job as the member may see it, the policy and the audit. */
  cancel?: {
    job(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
    authorize: WorkspacesContract['authorize'];
    audit: Pick<AuditContract, 'record'>;
  };
  now?: () => Date;
}): NotificationsContract & TeamInbox {
  const sealer = createSealer(config.encryptionKey);
  const now = config.now ?? (() => new Date());
  const deleteLinks = createDeleteLinks(config.deleteLinkKeys ?? fallbackDeleteLinkKeys(config.encryptionKey), now);
  const logoLinks = createLogoLinks(config.encryptionKey);
  const branding: QueuePorts['branding'] = async (ctx) => {
    const read = await config.branding?.(ctx);
    return (
      read && {
        name: read.name,
        accent: read.accent,
        brandColor: read.brandColor,
        logoUrl: read.logoFileId && `${config.origin}/l/logo/${logoLinks.token(ctx.workspaceId, read.logoFileId)}`,
      }
    );
  };
  // Loaded on first use: React Email templates are JSX, which the worker (plain node) never needs.
  const timeZone: QueuePorts['timeZone'] = config.timeZone ?? (async () => defaultTimeZone);
  const render: QueuePorts['render'] = async (template, data, sender, brand, zone) => {
    const { renderEmail } = await import('./infrastructure/templates/render.ts');
    return renderEmail(template, data, {
      locale: defaultLocale,
      timeZone: zone,
      origin: config.origin,
      synthetic: config.synthetic,
      sender,
      ...(brand && { branding: brand }),
    });
  };
  const queuePorts: QueuePorts = {
    render,
    branding,
    timeZone,
    seal: (value) => sealer.seal(value),
    hash: (email) => sealer.hash(email),
    insert,
    publishQueued,
    newId: uuidv7,
    now,
  };
  return {
    renderText: async (ctx, template, data, sender) => renderText(render, template, data, sender, await timeZone(ctx)),
    previewEmail: async (ctx, template, data, sender) => {
      // As `queueEmail` brands it: the caller's own workspace, in its transaction; Credalent's own emails read none.
      const brand = CREDALENT_OWN.has(template) ? undefined : await branding(ctx);
      const { subject, html, text } = await renderOnly(render, template, data, sender, brand, await timeZone(ctx));
      return { subject, html, text };
    },
    deleteUrl: (workspaceId, candidateId) => `${config.origin}/l/delete/${deleteLinks.token(workspaceId, candidateId)}`,
    cancelQueued,
    cancelScheduled: async (ctx, messageId) => {
      const cancel = config.cancel;
      if (!cancel) throw new Error('Cancelling a scheduled email is not wired in this app');
      return cancelScheduled(
        {
          find: async (tx, workspaceId, id) =>
            (
              await tx
                .select()
                .from(message)
                .where(and(eq(message.workspaceId, workspaceId), eq(message.id, id)))
                .for('update')
            )[0] as MessageRow | undefined,
          job: cancel.job,
          authorize: cancel.authorize,
          mark,
          // Ids and the template only: never the address or the text (AGENTS.md 1.2).
          auditCancelled: (c, row) =>
            cancel.audit.record(
              { tx: c.tx, workspaceId: c.workspaceId, actor: { type: 'user', id: c.userId } },
              {
                action: 'candidate.email_cancelled',
                subject: row.candidateId ? { type: 'candidate', id: row.candidateId } : { type: 'email', id: row.id },
                after: { messageId: row.id, jobId: row.jobId ?? null, template: row.template },
              },
            ),
        },
        ctx,
        messageId,
      );
    },
    hasQueued: async (ctx, causedBy, to) =>
      (
        await ctx.tx
          .select({ id: message.id })
          .from(message)
          .where(
            and(
              eq(message.workspaceId, ctx.workspaceId),
              eq(message.causedBy, causedBy),
              eq(message.recipientHash, sealer.hash(to)),
            ),
          )
          .limit(1)
      ).length > 0,
    queueEmail: (ctx, input) => queueEmail(queuePorts, ctx, input),
    prepareEmail: (ctx, input) => prepareEmail({ ...queuePorts, seal: (value) => sealer.seal(value) }, ctx, input),
    handOverRequestEmail: (ctx, input) =>
      handOverRequestEmail(
        {
          ...queuePorts,
          findRequestEmail,
          open: (sealed) => sealer.open<SealedEmail>(sealed),
          reseal: async (tx, id, sealed) => void (await tx.update(message).set({ sealed }).where(eq(message.id, id))),
        },
        ctx,
        input,
      ),
    async queueMemberEmail(
      ctx: { tx: Tx; workspaceId: string },
      userId: string,
      { latest, ...input }: QueueEmailInput<MemberTemplate> & { jobId?: string; latest?: Date },
    ) {
      // A rule turned off sends its own email no more (AIV-P2-192).
      const rule = ruleOfEmail(input.template);
      // SAFETY: mutation check: removed this return -> "turned off, a rule queues no email of its own, ..." failed
      if (rule && !(await readRule(ctx.tx, rule)).enabled) return false;
      const choices = inForce(await readChoices(ctx.tx, ctx.workspaceId, userId), !!config.summary);
      // With its notification off the summary has no row to carry this email, so it goes on its own.
      // SAFETY: mutation check: removed this line -> "with 'a candidate sends evidence' off, its email still goes" failed
      if (input.template === 'evidence-request-answered' && !(await readRule(ctx.tx, 'proof_answered')).enabled)
        choices.digest = false;
      const at = now();
      let when = memberEmailAt(input.template, choices, at, await timeZone(ctx));
      // SAFETY: mutation check: queued whatever `when` is -> "a member email follows their choices ..." failed
      if (!when) return false;
      // Held to just before what it is about (an interview), or past it, it would be of little use: it goes now.
      if (latest && when.getTime() >= latest.getTime() - SOON_MS) when = at;
      await queueEmail(queuePorts, ctx, {
        ...input,
        memberId: userId,
        ...(when > at && !input.notBefore && { notBefore: when }),
      });
      return true;
    },
    queueTestMessage: (db, { to, data }) =>
      withWorkspace(db, CREDALENT_TENANT, async (tx) => {
        await queueEmail(
          queuePorts,
          { tx, workspaceId: CREDALENT_TENANT },
          { template: 'needs-you', to, data, causedBy: uuidv7(), sender: credalentSender('Credalent') },
        );
      }),
    queueTeamEmail: (db, { to, data }) =>
      withWorkspace(db, CREDALENT_TENANT, async (tx) => {
        const fromHash = sealer.hash(data.email);
        // One address's sends wait for each other, so two at once cannot both count four (AGENTS.md 3.5).
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`notifications.team-sender:${fromHash}`}, 0))`,
        );
        const [recent] = await tx
          .select({ n: count() })
          .from(message)
          .where(
            and(
              eq(message.workspaceId, CREDALENT_TENANT),
              eq(message.senderHash, fromHash),
              gt(message.createdAt, new Date(now().getTime() - HOUR_MS)),
            ),
          );
        if ((recent?.n ?? 0) >= TEAM_EMAILS_PER_HOUR) return { limited: true, fromHash };
        const { messageId } = await queueEmail(
          {
            ...queuePorts,
            insert: async (t, row) => void (await t.insert(message).values({ ...row, senderHash: fromHash })),
          },
          { tx, workspaceId: CREDALENT_TENANT },
          {
            template: 'role-family-request',
            to,
            data,
            // The visitor's own send is the action that causes it (AGENTS.md 1.5).
            causedBy: uuidv7(),
            sender: {
              name: data.name,
              shortName: data.name.split(' ')[0] || data.name,
              email: data.email,
              workspace: 'Credalent',
            },
          },
        );
        return { messageId, fromHash };
      }),
  };
}

/** The worker's evidence-request reminders (AIV-P1-040): sealed with the request's email, so nothing is rendered here. */
export function createReminderQueue(config: {
  encryptionKey: string;
  now?: () => Date;
  /** The workspace's zone, for an overdue reminder's quiet time (AIV-P2-182); without it, Gulf time. */
  timeZone?: QueuePorts['timeZone'];
  /** NEEDS_YOU_SUMMARY, as `createNotifications`. */
  summary?: boolean;
}): ReminderQueue {
  const sealer = createSealer(config.encryptionKey);
  const now = config.now ?? (() => new Date());
  return {
    queueReminder: async (ctx, input) => {
      if (input.userId && input.template === 'interview-scheduled') {
        const overdue = await readRule(ctx.tx, 'scorecard_due');
        // Off, or fell due before it was turned on again: no backlog.
        if (!overdue.enabled || (input.dueAt && overdue.enabledAt && input.dueAt < overdue.enabledAt)) return null;
        const choices = inForce(await readChoices(ctx.tx, ctx.workspaceId, input.userId), !!config.summary);
        const at = now();
        const when = memberEmailAt('scorecard-overdue', choices, at, (await config.timeZone?.(ctx)) ?? defaultTimeZone);
        // Nothing now: the sweep asks again, so one held by quiet time goes after it.
        if (!when || when > at) return null;
      }
      const queued = await queueReminder(
        {
          findRequestEmail,
          open: (sealed) => sealer.open<SealedEmail>(sealed),
          seal: (value) => sealer.seal(value),
          insert,
          publishQueued,
          newId: uuidv7,
          now,
        },
        ctx,
        input,
      );
      // The overdue email is the scorecard notification's own: no "needs you" email repeats it.
      if (queued && input.userId && input.refId)
        await notificationStore(ctx.tx).markOwnEmail(
          ctx.workspaceId,
          input.userId,
          'scorecard_due',
          input.refId,
          now(),
        );
      return queued;
    },
  };
}

/** The worker's copies of an email the web app prepared (AIV-P2-211): one per recipient, with their own link. */
export function createPreparedQueue(config: { encryptionKey: string; now?: () => Date }) {
  const sealer = createSealer(config.encryptionKey);
  const ports = { ...sealer, insert, publishQueued, newId: uuidv7, now: config.now ?? (() => new Date()) };
  return (
    ctx: { tx: Tx; workspaceId: string },
    input: { sealed: string; to: string; causedBy: string; token: string },
  ) => queuePrepared(ports, ctx, input);
}

/** A "needs you" row older than this is not emailed (a member who turned email on again, a long outage). */
const EMAIL_WITHIN_DAYS = 7;

/**
 * The worker's sweep (AIV-P2-183): what needs a member and they have not seen, by email, once. Per member, in their own
 * workspace transaction (so role and job grant are those of this moment): work done elsewhere is closed first, then what
 * is due is queued and its rows marked. `message_needs_you_key` holds "once" across overlapping worker revisions.
 * Nothing at all where `outbound` is off. Counts only come back (AGENTS.md 1.2).
 */
export function createNeedsYouSweep({
  db,
  outbound,
  origin,
  synthetic,
  encryptionKey,
  workspaces,
  email,
  workspaceName,
  timeZone,
  workspaceIds,
  summary = false,
  now = () => new Date(),
  ...reads
}: WaitingReads & {
  db: Db;
  /** OUTBOUND (AIV-P1-165): off, the default and the pilot's setting, nothing is queued. */
  outbound: boolean;
  /** The web app's public origin, for the one button. */
  origin: string;
  synthetic: boolean;
  encryptionKey: string;
  /** NEEDS_YOU_SUMMARY: off, no summary is sent and what has no email of its own goes one by one. */
  summary?: boolean;
  workspaces: Pick<WorkspacesContract, 'authorize' | 'withWorkspace'>;
  /** The member's work email (identity's `getUser`); null with no such user. */
  email(tx: Tx, userId: string): Promise<string | null>;
  workspaceName(tx: Tx, workspaceId: string): Promise<string | null>;
  timeZone: QueuePorts['timeZone'];
  workspaceIds(): Promise<string[]>;
  now?: () => Date;
}) {
  const sealer = createSealer(encryptionKey);
  const feed = notificationFeed({
    ...reads,
    storeFor: notificationStore,
    authorize: (ctx, action) => workspaces.authorize(ctx, action),
    now,
  });
  const ports: QueuePorts = {
    render: (_template, data, sender) =>
      renderNeedsYou(data as NeedsYouData, { locale: defaultLocale, origin, synthetic, workspace: sender.workspace }),
    // Credalent's own email: no branding is read.
    branding: async () => undefined,
    timeZone,
    seal: (value) => sealer.seal(value),
    hash: (address) => sealer.hash(address),
    insert,
    publishQueued,
    newId: uuidv7,
    now,
  };

  const member = (workspaceId: string, userId: string) =>
    workspaces.withWorkspace({ userId }, workspaceId, async (ctx) => {
      const store = notificationStore(ctx.tx);
      // Read first: something added while the rows are read is newer than `at`, so it is still to be told.
      const at = now();
      const rows = await feed.unsent(ctx);
      const zone = await timeZone(ctx);
      const choices = inForce(await store.readChoices(workspaceId, userId), summary);
      const summed = choices.digest && (await store.emailedSince(workspaceId, userId, morningOf(at, zone)));
      const due = emailsDue(rows, choices, at, zone, summed);
      const to = due.length ? await email(ctx.tx, userId) : null;
      if (!to) return 0;
      const name = (await workspaceName(ctx.tx, workspaceId)) ?? 'Credalent';
      for (const group of due) {
        const [first] = group.toSorted((a, b) => a.tellingId.localeCompare(b.tellingId));
        if (!first) continue;
        const written = await readMessages(
          ctx.tx,
          group.flatMap((r) => (r.subject === 'operator_message' && r.refId ? [r.refId] : [])),
        );
        const messages = [...written.values()].map(({ title, body }) => ({ title, body }));
        // One message alone is the email the operator previewed: its button and where it leads.
        const only = group.length === 1 && first.refId ? written.get(first.refId) : undefined;
        await queueEmail(ports, ctx, {
          template: 'needs-you',
          to,
          causedBy: first.tellingId,
          sender: credalentSender(name),
          data: {
            what: [...new Set(group.map((r) => r.subject))],
            link: `${origin}${only ? TARGETS[only.target] : group.length === 1 ? pathOf(first) : '/app/notifications'}`,
            ...(messages.length && { messages }),
            ...(only && { button: only.button }),
          },
        });
        await store.markEmailed(
          workspaceId,
          userId,
          group.map((r) => r.id),
          at,
        );
      }
      return due.length;
    });

  return async function sweep(): Promise<{ queued: number; failed: number }> {
    const swept = { queued: 0, failed: 0 };
    // SAFETY: mutation check: removed this return -> "with OUTBOUND off nothing is queued ..." failed
    if (!outbound) return swept;
    for (const workspaceId of await workspaceIds()) {
      const since = daysBefore(now(), EMAIL_WITHIN_DAYS);
      const userIds = await withWorkspace(db, workspaceId, (tx) =>
        notificationStore(tx).unsentMembers(workspaceId, since),
      );
      for (const userId of userIds) {
        try {
          swept.queued += await member(workspaceId, userId);
        } catch (error) {
          // No longer a member: nothing is theirs to be told.
          if (error instanceof ForbiddenError) continue;
          // Another revision queued it first.
          if (error instanceof DbQueryError && error.constraint === 'message_needs_you_key') continue;
          swept.failed++;
          log.warn(
            { area: 'notifications', 'workspace.id': workspaceId, 'error.type': (error as Error).name },
            'needs-you email not queued',
          );
        }
      }
    }
    return swept;
  };
}

/** The worker's handler for EmailQueued.v1 on the notifications queue: sends through ACS and records the outcome. */
export function createEmailHandler(config: {
  encryptionKey: string;
  acs: AcsConfig;
  /** The send-time re-check's reads (AIV-P2-075), wired from the decisions, intake and candidates modules. */
  recheck: RecheckReads;
  now?: () => Date;
}): Handler<{ messageId: string }> {
  const sealer = createSealer(config.encryptionKey);
  const send = createAcsSender(config.acs);
  const now = config.now ?? (() => new Date());
  return {
    event: EmailQueuedV1,
    inbox,
    consumer: 'notifications.send',
    // AIV-P2-037: of a suspended workspace's emails, only the listed ones go; the rest wait.
    whilePaused: async (tx, { messageId }) => {
      const [row] = await tx.select({ template: message.template }).from(message).where(eq(message.id, messageId));
      // No row: there is nothing to send, or to hold.
      return !row || SENT_WHILE_PAUSED.has(row.template);
    },
    run: (steps, { messageId }, _envelope, delivery) =>
      sendQueued(
        {
          // Locked: an "Undo send" (cancelQueued) waits for a send in progress, then finds it sent.
          find: async (t, id) =>
            (await t.select().from(message).where(eq(message.id, id)).for('update'))[0] as MessageRow | undefined,
          open: (sealed) => sealer.open<SealedEmail>(sealed),
          send,
          mark,
          // The recipient appears only as its HMAC (AGENTS.md 1.2).
          // `row` is as it was found: one ended from `sending` was never refused.
          logSent: (row, status) =>
            log.info(
              {
                'notification.id': row.id,
                'notification.template': row.template,
                'notifications.recipient_hash': row.recipientHash,
              },
              status === 'sent'
                ? 'email sent'
                : status === 'cancelled'
                  ? 'email not sent: turned off, or its application or job no longer stands'
                  : row.status === 'sending'
                    ? 'email ended while sending: not confirmed as sent'
                    : 'email refused by ACS',
            ),
          publishNotDelivered: publishNotDelivered(now),
          // The candidate's own switch first (AIV-P2-193), then whether the application still stands.
          // A member's own email is checked again too: a held one may wait a weekend (AIV-P2-182).
          stillDue: async (tx, row) =>
            (await memberStillWants(config.recheck, tx, row)) &&
            !(await turnedOff(isMuted, config.recheck, tx, row)) &&
            (await stillDue(config.recheck, tx, row)),
          now,
        },
        steps,
        messageId,
        delivery?.last,
      ),
  };
}

/**
 * The worker's sweep of emails that never left (AIV-P2-242): a `queued` or `sending` row due over 24 hours ago is marked
 * `failed` and reported. It only ends rows, never sends or re-publishes: a person sends again. Left alone: a suspended
 * workspace, one reactivated in the last 24 hours and one still holding messages, whose emails waited on purpose.
 */
export function createUnsentEmailSweep({
  db,
  statuses,
  reactivatedSince,
  holding,
  now = () => new Date(),
}: {
  db: Db;
  statuses(): Promise<{ id: string; status: string }[]>;
  /** The workspaces an operator reactivated since then (the platform audit log). */
  reactivatedSince(since: Date): Promise<string[]>;
  /** Whether any of the workspace's messages is still held (`createHeldMessages`). */
  holding(workspaceId: string): Promise<boolean>;
  now?: () => Date;
}) {
  return async function sweep(): Promise<{ ended: number; failed: number }> {
    const swept = { ended: 0, failed: 0 };
    const before = new Date(now().getTime() - END_UNSENT_AFTER_MS);
    const justBack = new Set(await reactivatedSince(before));
    // SAFETY: mutation check: the suspended filter removed -> "leaves the emails that wait on purpose" failed
    const open = (await statuses()).filter((w) => w.status !== 'suspended' && !justBack.has(w.id));
    for (const workspaceId of [CREDALENT_TENANT, ...open.map((w) => w.id)])
      try {
        // SAFETY: mutation check: `holding` ignored -> "leaves the emails that wait on purpose" failed
        if (workspaceId !== CREDALENT_TENANT && (await holding(workspaceId))) continue;
        swept.ended += await withWorkspace(db, workspaceId, async (tx) => {
          const rows = await tx
            .update(message)
            .set({ status: 'failed' })
            .where(
              and(
                eq(message.workspaceId, workspaceId),
                // Literal statuses, so the planner can use the partial index.
                sql`${message.status} in ('queued', 'sending')`,
                sql`coalesce(${message.sendAfter}, ${message.createdAt}) < ${before.toISOString()}`,
              ),
            )
            .returning();
          for (const row of rows) await publishNotDelivered(now)(tx, row, 'failed');
          return rows.length;
        });
      } catch (error) {
        swept.failed++;
        log.error(
          { area: 'notifications', 'workspace.id': workspaceId, 'error.type': (error as Error).name },
          'unsent email sweep failed for a workspace',
        );
      }
    return swept;
  };
}

/**
 * Whether the member an email is for is still one, still sees its job and still wants email about its subject; and, for
 * an answered request, whether its proof still waits and they have not read of it since.
 */
async function memberStillWants(
  reads: Pick<RecheckReads, 'member' | 'requestWaits' | 'supportAccessWaits'>,
  tx: Tx,
  row: MessageRow,
) {
  if (!row.memberId) return true;
  // Whatever the template (a client's reply has no choice of its own): still a member, who still sees its job.
  if (!(await reads.member(tx, row.workspaceId, row.memberId, row.jobId ?? null))) return false;
  if (!(row.template in MEMBER_EMAILS)) return true;
  // Turned off while it waited.
  const rule = ruleOfEmail(row.template as TemplateName);
  if (rule && !(await readRule(tx, rule)).enabled) return false;
  // Refused, taken back, lapsed or no longer an admin: nothing to answer (AIV-P5-060).
  if (
    row.template === 'support-access-request' &&
    !(await reads.supportAccessWaits(tx, row.workspaceId, row.causedBy, row.memberId))
  )
    return false;
  if (row.template === 'evidence-request-answered') {
    if (!(await reads.requestWaits(tx, row.workspaceId, row.causedBy))) return false;
    const [seen] = await tx
      .select({ id: notification.id })
      .from(notification)
      .where(
        and(
          eq(notification.workspaceId, row.workspaceId),
          eq(notification.userId, row.memberId),
          eq(notification.subject, 'proof_answered'),
          eq(notification.jobId, row.jobId ?? row.causedBy),
          // The open row only: a cleared or closed one is about earlier answers, not this one.
          isNull(notification.clearedAt),
          isNull(notification.closedAt),
          gte(notification.seenAt, row.createdAt),
        ),
      )
      .limit(1);
    if (seen) return false;
  }
  const { emailOff } = await readChoices(tx, row.workspaceId, row.memberId);
  return !emailOff.includes(MEMBER_EMAILS[row.template as MemberTemplate].choice);
}

/** Why an answer email was not queued: the request id and a fixed reason only (AGENTS.md 1.2). */
const skipAnswerEmail = (requestId: string, why: string) =>
  log.info({ requestId, area: 'notifications' }, `answer email not queued: ${why}`);

/** The answered request, as the evidence portal hands it over in the candidate's send transaction: opaque ids only. */
type AnswerNoticeRequest = {
  workspaceId: string;
  id: string;
  candidateId: string;
  jobId: string;
  /** The member who created the request: My desk tells them too. */
  requestedBy: string;
};

/**
 * "A candidate answered your evidence request" (AIV-P2-163), in the candidate's send transaction (the web app queues it,
 * as it does `interview-time-picked`: the worker never renders JSX). The member who created the request gets
 * `evidence-request-answered` from Credalent, once per request. A sender who no longer recruits in the workspace is not
 * told (My desk tells the others), nor is anyone about a job that is gone. In a savepoint: a failure here is logged by
 * request id only and never rolls back the candidate's answers.
 */
export function createAnswerNotice(config: {
  notifications: Pick<NotificationsContract, 'queueMemberEmail'>;
  /** The web app's public origin, for the profile link. */
  origin: string;
  /** Whether that member is still an active admin or recruiter (workspaces' `recruitsAsSystem`). */
  recruits(tx: Tx, workspaceId: string, userId: string): Promise<boolean>;
  /** Their work email (identity's `getUser`); null with no such user. */
  email(tx: Tx, userId: string): Promise<string | null>;
  jobTitle(tx: Tx, workspaceId: string, jobId: string): Promise<string | null>;
  workspaceName(tx: Tx, workspaceId: string): Promise<string | null>;
}) {
  async function notify(tx: Tx, { workspaceId, id: requestId, candidateId, jobId, requestedBy }: AnswerNoticeRequest) {
    const ctx = { tx, workspaceId };
    // One email per request, which `message_evidence_request_answered_key` holds: an answer sent again finds it here.
    if ((await statusesByCause(ctx, 'evidence-request-answered', [requestId])).size) return;
    // SAFETY: mutation check: removed the recruits check -> "a sender who left the workspace is not emailed ..." failed
    if (!(await config.recruits(tx, workspaceId, requestedBy)))
      return skipAnswerEmail(requestId, 'its sender has left');
    const to = await config.email(tx, requestedBy);
    const jobTitle = await config.jobTitle(tx, workspaceId, jobId);
    if (!to || !jobTitle) return skipAnswerEmail(requestId, 'no address or job');
    await config.notifications.queueMemberEmail(ctx, requestedBy, {
      template: 'evidence-request-answered',
      to,
      causedBy: requestId,
      jobId,
      sender: credalentSender((await config.workspaceName(tx, workspaceId)) ?? 'Credalent'),
      data: { jobTitle, link: `${config.origin}/app/candidates/${candidateId}?job=${jobId}` },
    });
  }
  return async (tx: Tx, request: AnswerNoticeRequest): Promise<void> => {
    // SAFETY: mutation check: removed this try/catch, or the savepoint (kept the try/catch) -> "a failing notice never
    // rolls back the candidate's answers" failed
    try {
      await tx.transaction((sp) => notify(sp, request));
    } catch (error) {
      log.warn(
        { requestId: request.id, area: 'notifications', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'answer email failed',
      );
    }
  };
}

/**
 * The web app's Event Grid webhook (apps/web/src/app/api/webhooks/acs-email): answers the handshake, or applies each
 * delivery report in its own transaction. Throws ZodError on a body that is not Event Grid's, and ReportTooEarly when
 * a report names no row yet (the route answers 503, so Event Grid retries).
 */
export async function handleEventGrid(
  db: Db,
  body: unknown,
  now: () => Date = () => new Date(),
): Promise<{ validationResponse: string } | { updated: number }> {
  const parsed = parseEventGrid(body);
  if ('validationResponse' in parsed) return parsed;
  let updated = 0;
  for (const report of parsed.reports)
    updated += await db.transaction((tx) => applyDeliveryReport(tx, report, publishNotDelivered(now)));
  return { updated };
}

// The in-app notifications (AIV-P2-179): the bell's contract, the worker's handlers and sweeps.

/** The bell's and the page's reads and writes, on the request's context. The app passes the four module contracts. */
export const createNotificationFeed = ({
  workspaces,
  now = () => new Date(),
  ...reads
}: WaitingReads & { workspaces: Pick<WorkspacesContract, 'authorize'>; now?: () => Date }): NotificationFeed =>
  notificationFeed({
    ...reads,
    storeFor: notificationStore,
    authorize: (ctx, action) => workspaces.authorize(ctx, action),
    now,
  });

/**
 * One notification for the given members, in the caller's workspace transaction (a support reply, an operator's
 * message): grouped with the member's open row of the same `groupKey`. Not authorised itself: the caller chose the
 * members, and every read checks their role and job grant again.
 */
export const storeNotification = async (
  ctx: { tx: Tx; workspaceId: string },
  input: NewNotification,
): Promise<void> => {
  await addNotification(notificationStore(ctx.tx), ctx.workspaceId, input);
};

/** What a "Needs you" row asked for is no longer open (support access answered or lapsed): closed for every member. */
export const closeNotifications = async (
  ctx: { tx: Tx; workspaceId: string },
  { subject, kind, refId, at }: { subject: NotificationSubject; kind?: NotificationKind; refId: string; at: Date },
): Promise<void> =>
  void (await ctx.tx
    .update(notification)
    .set({ closedAt: at })
    .where(
      and(
        eq(notification.workspaceId, ctx.workspaceId),
        eq(notification.subject, subject),
        // A row stored before its subject had a `refId` is about its job (AIV-P1-786).
        or(eq(notification.refId, refId), and(isNull(notification.refId), eq(notification.jobId, refId))),
        kind && eq(notification.kind, kind),
        isNull(notification.closedAt),
      ),
    ));

/**
 * The bell's half of a hand-over's request (AIV-P2-233), for `createWorkspaces`: only the asked admin is told, by ids
 * alone, and the row closes with whatever ends the wait. The workspace holds one request, so its id is the row's.
 */
export const handOverBell = (now: () => Date): HandOverHooks => ({
  asked: (tx, workspaceId, toUserId) =>
    storeNotification(
      { tx, workspaceId },
      {
        userIds: [toUserId],
        subject: 'owner_hand_over',
        groupKey: `owner_hand_over:${workspaceId}`,
        refId: workspaceId,
        at: now(),
      },
    ),
  closed: (tx, workspaceId) =>
    closeNotifications({ tx, workspaceId }, { subject: 'owner_hand_over', refId: workspaceId, at: now() }),
});

/** The member opened what their own "Needs you" row points at (a support reply), so it no longer waits. */
export const settleRead = async (
  ctx: { tx: Tx; workspaceId: string; userId: string },
  { subject, refId, at }: { subject: NotificationSubject; refId: string; at: Date },
): Promise<void> => {
  const store = notificationStore(ctx.tx);
  // SAFETY: only the reader's own rows: an admin opening a colleague's request settles nothing of theirs.
  const rows = (await store.openWaiting(ctx.workspaceId, ctx.userId, [subject])).filter((r) => r.refId === refId);
  if (rows.length) await store.close(ctx.workspaceId, rows, at);
};

/** Records what happened for the people it concerns, in the workspace's transaction. */
async function record(
  reads: RecipientReads,
  tx: Tx,
  workspaceId: string,
  happened: Happened,
  at: Date,
  /**
   * The action that happened, as the subject's own email names it (`causedBy`), and when: an email queued before it was
   * for an earlier send of the same thing.
   */
  cause?: { id: string; occurredAt: Date },
) {
  const notice = noticeFor(happened);
  // Nobody is told of their own approval (AIV-P1-788).
  const approver = happened.event === 'guide_approved' ? happened.approvedBy : null;
  const userIds = (await recipientsOf(reads, tx, workspaceId, notice)).filter((id) => id !== approver);
  const { to: _to, ...row } = notice;
  // Whose own email was queued, in the action's transaction, before this event was relayed.
  const template = SPOKEN_BY[notice.subject];
  const told =
    template && cause
      ? await tx
          .select({ memberId: message.memberId })
          .from(message)
          .where(
            and(
              eq(message.workspaceId, workspaceId),
              eq(message.template, template),
              eq(message.causedBy, cause.id),
              // Its own email is queued after the event, in the same transaction.
              gte(message.createdAt, cause.occurredAt),
            ),
          )
      : [];
  const ownEmailed = new Set(told.flatMap((r) => r.memberId ?? []));
  await storeNotification({ tx, workspaceId }, { ...row, userIds, ownEmailed, at });
}

/** What the handlers read, as the system, from the modules that own it. A record no longer there gives null. */
export type InboxReads = RecipientReads & {
  request(
    tx: Tx,
    workspaceId: string,
    requestId: string,
  ): Promise<{ requestedBy: string; jobId: string; candidateId: string } | null>;
  /** Who approved the scoring guide version; null when nobody is on record. */
  approver(tx: Tx, workspaceId: string, rubricVersionId: string): Promise<string | null>;
  /** Whether any application has reached the job. */
  hasCvs(tx: Tx, workspaceId: string, jobId: string): Promise<boolean>;
  arrival(
    tx: Tx,
    workspaceId: string,
    sourceId: string,
  ): Promise<{ jobId: string; personId: string; addedBy: string | null } | null>;
  interview(
    tx: Tx,
    workspaceId: string,
    interviewId: string,
  ): Promise<{ jobId: string; candidateId: string; interviewerUserId: string } | null>;
  timeOffer(
    tx: Tx,
    workspaceId: string,
    offerId: string,
  ): Promise<{ jobId: string; candidateId: string; offeredBy: string } | null>;
};

const returned = (jobId: string, candidateId: string | null, sentBy: string | null, onDesk: boolean): Happened => ({
  event: 'email_returned',
  jobId,
  candidateId,
  sentBy,
  onDesk,
});

/**
 * The worker's handlers, one per event, each beside the event's other handlers on the queue its type already goes to
 * (`apps/backend/worker/src/main.ts`), once per message id (`notifications.inbox`). The events of other modules come
 * from the worker's composition root, so this module needs no package edge to them.
 */
export function createInboxHandlers(config: {
  events: {
    requestAnswered: EventDefinition<{ requestId: string }>;
    rubricSubmitted: EventDefinition<{ jobId: string; rubricVersionId: string }>;
    rubricApproved: EventDefinition<{ jobId: string; rubricVersionId: string }>;
    applicationReceived: EventDefinition<{ sourceId: string }>;
    interviewScheduled: EventDefinition<{ interviewId: string }>;
  };
  reads: InboxReads;
  now?: () => Date;
}) {
  const { events, reads } = config;
  const now = config.now ?? (() => new Date());
  const handler = <P>(
    name: string,
    event: EventDefinition<P>,
    happened: (tx: Tx, workspaceId: string, payload: P) => Promise<Happened | null>,
    causeOf?: (payload: P) => string,
  ) =>
    ({
      event,
      inbox,
      consumer: `notifications.inbox.${name}`,
      async handle(tx, payload, { workspaceId, occurredAt }) {
        const found = await happened(tx, workspaceId, payload);
        const cause = causeOf && { id: causeOf(payload), occurredAt: new Date(occurredAt) };
        if (found) await record(reads, tx, workspaceId, found, now(), cause);
      },
    }) satisfies Handler<P>;

  return [
    handler(
      'proof-sent',
      events.requestAnswered,
      async (tx, w, { requestId }) => {
        const found = await reads.request(tx, w, requestId);
        return (
          found && {
            event: 'proof_sent',
            jobId: found.jobId,
            candidateId: found.candidateId,
            askedBy: found.requestedBy,
          }
        );
      },
      (p) => p.requestId,
    ),
    handler(
      'guide-sent',
      events.rubricSubmitted,
      async (_tx, _w, { jobId }) => ({ event: 'guide_sent', jobId }),
      (p) => p.rubricVersionId,
    ),
    handler(
      'guide-approved',
      events.rubricApproved,
      async (tx, w, { jobId, rubricVersionId }) => ({
        event: 'guide_approved',
        jobId,
        approvedBy: await reads.approver(tx, w, rubricVersionId),
        hasCvs: await reads.hasCvs(tx, w, jobId),
      }),
      (p) => p.rubricVersionId,
    ),
    handler('cv-arrived', events.applicationReceived, async (tx, w, { sourceId }) => {
      const found = await reads.arrival(tx, w, sourceId);
      // CVs are in: "You can add CVs now" no longer needs anyone (AIV-P1-786).
      if (found)
        // Only what asked for CVs: an approval told as news stays.
        await closeNotifications(
          { tx, workspaceId: w },
          { subject: 'guide_approved', kind: 'needs_you', refId: found.jobId, at: now() },
        );
      // A link a member added by hand is not a CV that came in.
      return found && !found.addedBy ? { event: 'cv_arrived', jobId: found.jobId, candidateId: found.personId } : null;
    }),
    handler('interview-booked', events.interviewScheduled, async (tx, w, { interviewId }) => {
      const found = await reads.interview(tx, w, interviewId);
      return (
        found && {
          event: 'interview_booked',
          jobId: found.jobId,
          candidateId: found.candidateId,
          interviewId,
          interviewer: found.interviewerUserId,
        }
      );
    }),
    handler('email-returned', EmailNotDeliveredV1, async (tx, w, { messageId, causedBy, template }) => {
      if (template === 'evidence-request' || template === 'evidence-request-reminder') {
        const found = await reads.request(tx, w, causedBy);
        // Only the request's own email is on the desk ("Send again"): a bounced reminder is listed nowhere there, so
        // nothing done elsewhere may close it.
        return found && returned(found.jobId, found.candidateId, found.requestedBy, template === 'evidence-request');
      }
      if (template === 'interview-times') {
        const found = await reads.timeOffer(tx, w, causedBy);
        return found && returned(found.jobId, found.candidateId, found.offeredBy, true);
      }
      // shortcut: any other email is told only when its row names its job (decision emails, recruiter messages); an
      // interview invitation or a client's pack link names none. Give those sends a `jobId` if recruiters miss them.
      const [row] = await tx
        .select({ jobId: message.jobId, candidateId: message.candidateId, memberId: message.memberId })
        .from(message)
        .where(eq(message.id, messageId));
      // A member's own email names its job only to be checked when it goes: nobody else is told it bounced.
      return row?.jobId && !row.memberId ? returned(row.jobId, row.candidateId, null, false) : null;
    }),
  ];
}

/** One workspace's work at a time, under its RLS; one failure never stops the others, the next pass tries again. */
async function eachWorkspace(
  config: { db: Db; workspaceIds(): Promise<string[]> },
  what: string,
  work: (tx: Tx, workspaceId: string) => Promise<number>,
) {
  const ids = await config.workspaceIds();
  let done = 0;
  for (const workspaceId of ids)
    try {
      done += await withWorkspace(config.db, workspaceId, (tx) => work(tx, workspaceId));
    } catch (error) {
      log.error(
        { area: 'notifications', workspaceId, 'error.type': error instanceof Error ? error.name : 'unknown' },
        `${what} failed for a workspace`,
      );
    }
  return { workspaces: ids.length, done };
}

/**
 * "A scorecard is due": the worker's sweep over interviews whose time has passed with no scorecard, each told once per
 * time (a moved interview again). `due` is the interviews composition's `readDueScorecardsAsSystem`. Counts only.
 */
export function createScorecardDueSweep(config: {
  db: Db;
  reads: RecipientReads;
  due(
    tx: Tx,
    workspaceId: string,
    from: Date,
    to: Date,
  ): Promise<
    { interviewId: string; jobId: string; candidateId: string; interviewerUserId: string; scheduledAt: Date }[]
  >;
  workspaceIds(): Promise<string[]>;
  now?: () => Date;
}) {
  const now = config.now ?? (() => new Date());
  return () =>
    eachWorkspace(config, 'scorecard due sweep', async (tx, workspaceId) => {
      const at = now();
      const store = notificationStore(tx);
      let told = 0;
      // Turned on again, it starts from then: what fell due while it was off is not sent now.
      const { enabledAt } = await readRule(tx, 'scorecard_due');
      const earliest = daysBefore(at, SCORECARD_DUE_DAYS);
      // SAFETY: mutation check: used `earliest` alone -> "turned on again, the backlog is not sent" failed
      const from = enabledAt && enabledAt > earliest ? enabledAt : earliest;
      for (const due of await config.due(tx, workspaceId, from, at)) {
        const notice = noticeFor({ event: 'scorecard_due', interviewer: due.interviewerUserId, ...due });
        const { to: _to, ...row } = notice;
        const userIds = [];
        for (const userId of await recipientsOf(config.reads, tx, workspaceId, notice))
          if (!(await store.hasGroup(workspaceId, userId, notice.groupKey))) userIds.push(userId);
        // `once`: another revision's sweep may be telling the same interview right now.
        told += await addNotification(store, workspaceId, { ...row, userIds, at }, { once: true });
      }
      return told;
    });
}

/** Deletes rows 90 days after their last change (ADR-028 point 7), every workspace in its own transaction. */
export function createNotificationPurge(config: { db: Db; workspaceIds(): Promise<string[]>; now?: () => Date }) {
  const now = config.now ?? (() => new Date());
  return () =>
    eachWorkspace(config, 'notification purge', (tx, workspaceId) =>
      notificationStore(tx).purge(workspaceId, daysBefore(now(), KEPT_DAYS)),
    ).then(forgetOldRecipients);
  // Who a message reached is kept no longer than its notifications (ADR-028 point 7).
  async function forgetOldRecipients(swept: { workspaces: number; done: number }) {
    await config.db.transaction((tx) => forgetRecipients(tx, daysBefore(now(), KEPT_DAYS)));
    return swept;
  }
}

// A candidate's notifications and email choices (AIV-P2-193, AIV-P2-194). No recruiter side calls these: only the
// candidate site, over the account's own scoped transaction, and the worker's send check and retention pass.

/** The account's rows in `tx`, a transaction scoped to that account (`withCandidateAccount`). */
export const createCandidateInbox = (tx: Tx, accountId: string, now: () => Date = () => new Date()): CandidateInbox =>
  candidateInbox(candidateStore(tx), accountId, now);

/**
 * Copies the account's switched-off emails onto one of its linked candidate records, in that workspace's transaction,
 * for the worker to read when an email goes. `off` comes from the account's own choices; the rest of the rows go.
 */
export async function mirrorEmailChoices(
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  off: readonly SwitchableSubject[],
): Promise<void> {
  await tx
    .delete(candidateMute)
    .where(and(eq(candidateMute.workspaceId, workspaceId), eq(candidateMute.candidateId, candidateId)));
  if (off.length)
    await tx
      .insert(candidateMute)
      .values(off.map((subject) => ({ workspaceId, candidateId, subject })))
      .onConflictDoNothing();
}

async function isMuted(tx: Tx, workspaceId: string, candidateIds: string[], subject: 'asked' | 'news') {
  const [row] = await tx
    .select({ subject: candidateMute.subject })
    .from(candidateMute)
    .where(
      and(
        eq(candidateMute.workspaceId, workspaceId),
        inArray(candidateMute.candidateId, candidateIds),
        eq(candidateMute.subject, subject),
      ),
    );
  return !!row;
}

/**
 * A Credalent email to a candidate account about nothing of any workspace (AIV-P2-194: "Your question has an answer";
 * AIV-P4-005: a Plus renewal that failed), in the caller's transaction and the reserved Credalent tenant, which no workspace can read. `candidateId` on the row is
 * the account id, so deleting the account deletes it.
 */
export async function queueAccountEmail(
  notifications: Pick<NotificationsContract, 'queueEmail'>,
  tx: Tx,
  input: {
    template: 'question-answered' | 'plus-payment-failed' | 'privacy-check' | 'privacy-done';
    accountId: string;
    to: string;
    link: string;
    causedBy: string;
  },
): Promise<void> {
  await inCredalentTenant(tx, () =>
    notifications.queueEmail(
      { tx, workspaceId: CREDALENT_TENANT },
      {
        template: input.template,
        to: input.to,
        causedBy: input.causedBy,
        candidateId: input.accountId,
        sender: credalentSender('Credalent'),
        data: { link: input.link },
      },
    ),
  );
}

/**
 * A Credalent email to someone on, or invited to, its own operator team (AIV-P2-202, AIV-P2-203): an invitation or "your
 * role changed", from the operator who caused it. In the caller's transaction, so none is sent unless the change
 * commits, and in the reserved Credalent tenant, which no workspace can read. Never to a candidate or a customer.
 */
export async function queueOperatorEmail<
  T extends 'operator-invitation' | 'operator-role-changed' | 'owner-change-stopped',
>(
  notifications: Pick<NotificationsContract, 'queueEmail'>,
  tx: Tx,
  input: Pick<QueueEmailInput<T>, 'template' | 'to' | 'causedBy' | 'sender' | 'data'>,
): Promise<void> {
  await inCredalentTenant(tx, () => notifications.queueEmail({ tx, workspaceId: CREDALENT_TENANT }, input));
}

/** A summary's cause is its Gulf day, written as a UUID: the day's digits and nothing else. */
const dayId = (day: string) => `00000000-0000-4000-8000-0000${day.replaceAll('-', '')}`;

/**
 * The emails to operators about what their bell holds (AIV-P2-231), queued by the worker's sweep in the reserved
 * Credalent tenant. `message_operator_bell_key` holds "once" per template, cause and address across overlapping worker
 * revisions; looking first only spares the log a refused insert every minute. Counts and a link to `/ops`, nothing else.
 */
export function createOperatorBellMail({
  db,
  origin,
  synthetic,
  encryptionKey,
  now = () => new Date(),
}: {
  db: Db;
  origin: string;
  synthetic: boolean;
  encryptionKey: string;
  now?: () => Date;
}) {
  type Template = 'operator-waiting' | 'operator-summary';
  const sealer = createSealer(encryptionKey);
  const ports: QueuePorts = {
    render: (template, data) =>
      renderOperatorBell(template as Template, data as OperatorBellData, { locale: defaultLocale, origin, synthetic }),
    branding: async () => undefined,
    timeZone: async () => defaultTimeZone,
    seal: (value) => sealer.seal(value),
    hash: (address) => sealer.hash(address),
    insert,
    publishQueued,
    newId: uuidv7,
    now,
  };
  const sent = (template: Template, to: string, causes: string[]): Promise<ReadonlySet<string>> =>
    causes.length === 0
      ? Promise.resolve(new Set<string>())
      : withWorkspace(db, CREDALENT_TENANT, async (tx) => {
          const rows = await tx
            .select({ causedBy: message.causedBy })
            .from(message)
            .where(
              and(
                eq(message.workspaceId, CREDALENT_TENANT),
                eq(message.template, template),
                eq(message.recipientHash, sealer.hash(to)),
                inArray(message.causedBy, causes),
              ),
            );
          return new Set(rows.map((r) => r.causedBy));
        });
  const queue = async (template: Template, to: string, causedBy: string, data: Omit<OperatorBellData, 'link'>) => {
    try {
      await withWorkspace(db, CREDALENT_TENANT, (tx) =>
        queueEmail(
          ports,
          { tx, workspaceId: CREDALENT_TENANT },
          { template, to, causedBy, sender: credalentSender('Credalent'), data: { ...data, link: `${origin}/ops` } },
        ),
      );
      return true;
    } catch (error) {
      // Another revision queued it first.
      if (error instanceof DbQueryError && error.constraint === 'message_operator_bell_key') return false;
      throw error;
    }
  };
  return {
    told: (to: string, itemIds: string[]) => sent('operator-waiting', to, itemIds),
    waiting: (to: string, itemId: string, data: Omit<OperatorBellData, 'link'>) =>
      queue('operator-waiting', to, itemId, data),
    summary: async (to: string, day: string, data: Omit<OperatorBellData, 'link'>) =>
      (await sent('operator-summary', to, [dayId(day)])).size === 0 && queue('operator-summary', to, dayId(day), data),
  };
}

/**
 * "How to sign in" from an operator to a member of `workspaceId` (AIV-P2-204), in the caller's transaction, which is
 * that workspace's own, with the person's opaque user id on the row: the worker sends it only while they are still an
 * active member there (`memberStillWants`), so someone removed between the press and the send gets nothing. At most one
 * an hour per person in a workspace: false, queuing nothing, when one was queued in the hour before `now` and was not
 * cancelled or refused. Two sends at once wait for each other on the person's lock, so one is queued (AGENTS.md 3.5).
 */
export async function queueSignInHelp(
  notifications: Pick<NotificationsContract, 'queueEmail'>,
  tx: Tx,
  input: Pick<QueueEmailInput<'sign-in-help'>, 'to' | 'causedBy' | 'sender' | 'data'> & {
    workspaceId: string;
    userId: string;
    now: Date;
  },
): Promise<boolean> {
  const { workspaceId, userId, now, ...email } = input;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`notifications.sign-in-help:${userId}`}, 0))`);
  // SAFETY: the limit is read from the stored emails, under the lock: never from memory, which a second server lacks.
  const [recent] = await tx
    .select({ id: message.id })
    .from(message)
    .where(
      and(
        eq(message.workspaceId, workspaceId),
        eq(message.template, 'sign-in-help'),
        eq(message.memberId, userId),
        gt(message.createdAt, new Date(now.getTime() - HOUR_MS)),
        // One that never left (the person was no longer a member, or the provider refused it) holds nobody back.
        notInArray(message.status, ['cancelled', 'failed']),
      ),
    )
    .limit(1);
  if (recent) return false;
  await notifications.queueEmail({ tx, workspaceId }, { ...email, template: 'sign-in-help', memberId: userId });
  return true;
}

/**
 * Queues an invitation's new email (AIV-P5-084), in the change's transaction. What still waits for the invitation it
 * replaces is taken back first: a mistyped address must not get it after all. One already being sent cannot be.
 */
export async function queueReplacementInvitation(
  notifications: Pick<NotificationsContract, 'cancelQueued' | 'queueEmail'>,
  ctx: { tx: Tx; workspaceId: string },
  replacedInvitationId: string,
  email: QueueEmailInput<'member-invitation'>,
): Promise<void> {
  await notifications.cancelQueued(ctx, replacedInvitationId, 'member-invitation');
  await notifications.queueEmail(ctx, email);
}

/** Deletes the emails `queueAccountEmail` queued for an account. */
export async function eraseAccountEmails(tx: Tx, accountId: string): Promise<void> {
  await inCredalentTenant(tx, () =>
    tx.delete(message).where(and(eq(message.workspaceId, CREDALENT_TENANT), eq(message.candidateId, accountId))),
  );
}

/** `work` with the transaction's workspace set to the reserved tenant, then put back. */
async function inCredalentTenant(tx: Tx, work: () => Promise<unknown>): Promise<void> {
  const [before] = await tx.execute<{ workspace: string | null }>(
    sql`select current_setting('app.workspace_id', true) as workspace`,
  );
  await tx.execute(sql`select set_config('app.workspace_id', ${CREDALENT_TENANT}, true)`);
  // Not in a `finally`: after a failed statement the transaction is aborted and rolls back anyway.
  await work();
  await tx.execute(sql`select set_config('app.workspace_id', ${before?.workspace ?? ''}, true)`);
}

/** The worker's retention pass over candidates' rows (90 days, ADR-028 point 7), each account in its own transaction. */
export function createCandidateNotificationPurge(config: { db: Db; now?: () => Date }) {
  const now = config.now ?? (() => new Date());
  return async () => {
    const accounts = await config.db.select().from(candidateInboxIndex);
    let done = 0;
    for (const { accountId } of accounts)
      try {
        done += await withCandidateAccount(config.db, accountId, (tx) =>
          candidateStore(tx).purge(accountId, daysBefore(now(), KEPT_DAYS)),
        );
      } catch (error) {
        log.error(
          { area: 'notifications', 'error.type': error instanceof Error ? error.name : 'unknown' },
          'candidate notification purge failed for an account',
        );
      }
    return { accounts: accounts.length, done };
  };
}

/** Read only while a workspace's admin allows support in (AIV-P5-083): called only from server/operator.ts. */
export { supportDeliveriesAsSystem } from './infrastructure/supportReads.ts';

// Operator messages and automatic rules (AIV-P2-190 to AIV-P2-192).

/** The console's reads and writes; the caller checks the operator's role first. */
export const createMessageConsole = ({
  db,
  audit,
  reads,
  now = () => new Date(),
}: {
  db: Db;
  audit: AuditContract;
  reads: BroadcastReads;
  now?: () => Date;
}) => ({
  messages: broadcastConsole({ inTx: (work) => db.transaction(work), audit, reads, now }),
  rules: ruleConsole({ inTx: (work) => db.transaction(work), audit, now }),
});

/** The worker's fan-out of the messages that are due. */
export const createMessageSweep = (ports: { db: Db; reads: BroadcastReads; now?: () => Date }) =>
  broadcastSweep({
    inTx: (work) => ports.db.transaction(work),
    reads: ports.reads,
    now: ports.now ?? (() => new Date()),
  });

/** Service news for candidates that has gone out and has not been ended, for their site to list on its next read. */
export const candidateMessages = async (tx: Tx, now: Date) =>
  (
    await tx
      .select()
      .from(broadcast)
      .where(
        and(
          // Only service news is ever stored with this role (`rolesReached`).
          sql`'candidate' = any(${broadcast.roles})`,
          // From its start: a workspace that keeps failing must not keep it from candidates.
          sql`${broadcast.startedAt} is not null`,
          isNull(broadcast.endedAt),
          gt(broadcast.sendAt, daysBefore(now, KEPT_DAYS)),
        ),
      )
  ).map((b) => ({ id: b.id, kind: b.kind, sentAt: b.sendAt, title: b.title, body: b.body }));

/**
 * Emails queued since `since`, and any still queued or sending however old, per template and status (AIV-P5-023):
 * counts only, never a recipient, subject or body.
 * A scheduled or undo-window email is due at `send_after`; a `held` one is never sent.
 */
export function createEmailDeliveryCounts(db: Db): EmailDeliveryCounts {
  const countsFor = (workspaceId: string, since: Date, dueBefore: Date) =>
    withWorkspace(db, workspaceId, (tx) =>
      tx
        .select({
          template: message.template,
          status: message.status,
          count: count(),
          stuck: sql<number>`count(*) filter (where ${message.status} in ('queued', 'sending') and coalesce(${message.sendAfter}, ${message.createdAt}) < ${dueBefore.toISOString()})::int`,
        })
        .from(message)
        .where(
          and(
            eq(message.workspaceId, workspaceId),
            // Literal statuses, so the planner can use the partial index: a dead worker's rows never age out.
            or(gte(message.createdAt, since), sql`${message.status} in ('queued', 'sending')`),
          ),
        )
        .groupBy(message.template, message.status),
    );
  // Credalent's own mail (team inbox, account and operator emails) is under its reserved tenant, not a workspace.
  return { countsFor, countsForCredalent: (since, dueBefore) => countsFor(CREDALENT_TENANT, since, dueBefore) };
}
