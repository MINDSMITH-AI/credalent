import { inboxTable, outboxTable } from '@credalent/db/outbox';
import { candidateAccountPolicy, jobScopePolicy, tenantPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgPolicy,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { CHOICE_SUBJECTS } from '../domain/choices.ts';
import { CANDIDATE_SUBJECTS, SWITCHABLE } from '../domain/candidate.ts';
import { MESSAGE_STATUSES } from '../domain/email.ts';
import { NOTIFICATION_KINDS, SUBJECT_NAMES } from '../domain/inbox.ts';
import {
  AUDIENCE_ROLES,
  BODY_MAX,
  BUTTON_MAX,
  SCOPES,
  SECOND_PERSON_OVER,
  TARGET_KEYS,
  TITLE_MAX,
} from '../domain/broadcast.ts';
import { RULE_KEYS, WORDS_MAX } from '../domain/rules.ts';

export const notifications = pgSchema('notifications');

const tz = { withTimezone: true } as const;

// The delivery-report webhook knows only ACS's message id, not the workspace. These two policies let aivera_app read
// and mark exactly the row whose provider id the transaction names (`app.provider_message_id`, set only by
// applyDeliveryReport); every other read stays behind the tenant policy (ADR-005, tests/integration/src/tenancy.test.ts).
// Accepted risk: in that one transaction any column of that row could be updated; only the status is.
const namedProviderId = sql`provider_message_id = nullif(current_setting('app.provider_message_id', true), '')`;

/**
 * The send log (AIV-P0-017). `sealed` is the recipient, reply-to, subject and rendered bodies, encrypted at column
 * level (AES-256-GCM); only `recipient_hash` (an HMAC) may be logged. Never log a row.
 * shortcut: a `pack-results` row's sealed report (AIV-P1-306: candidates' names, decisions, scores and findings) outlives a
 * candidate's erasure, as a share's view does; AIV-P3-014 (delete my data) must clear it.
 */
export const message = notifications
  .table(
    'message',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      template: text().notNull(),
      recipientHash: text('recipient_hash').notNull(),
      sealed: text().notNull(),
      status: text({ enum: MESSAGE_STATUSES }).notNull(),
      providerMessageId: text('provider_message_id'),
      /** The human-confirmed action that caused the send (AGENTS.md 1.5): an opaque id from the calling module. */
      causedBy: uuid('caused_by').notNull(),
      /**
       * The candidates module's opaque person id, on an email to a candidate that their timeline shows (AIV-P2-073); null
       * on every other email. Never a name or an address.
       */
      candidateId: uuid('candidate_id'),
      /** The member an email about their own work goes to (AIV-P2-182): checked again when it goes. */
      memberId: uuid('member_id'),
      /** The job a candidate email is about (AIV-P2-073), or a member's (checked when it goes); an opaque id. */
      jobId: uuid('job_id'),
      createdAt: timestamp('created_at', tz).notNull(),
      sentAt: timestamp('sent_at', tz),
      /** Not sent before this time (AIV-P2-075 "Tomorrow at 09:00"; AIV-P1-268 a shortlist's "Undo send"). */
      sendAfter: timestamp('send_after', tz),
      /**
       * The HMAC of the address a website visitor wrote from, on a team-inbox email (AIV-P5-014: its per-address limit,
       * ADR-022); null on every other email. Never the address.
       * shortcut: a team-inbox row keeps the visitor's sealed name, address and note with no retention or deletion path
       * (no workspace or candidate reaches the reserved tenant); AIV-P5-016 (#297), which stores these requests, must add both.
       */
      senderHash: text('sender_hash'),
    },
    (t) => [
      check(
        'message_status_check',
        sql`${t.status} in ('queued', 'sending', 'sent', 'failed', 'bounced', 'cancelled', 'held')`,
      ),
      // One ACS message id names one row.
      uniqueIndex('message_provider_message_id_key').on(t.providerMessageId),
      // One invitation per interview and slot (AIV-P2-090): its cause is the slot's id, so a repeat or a double click
      // queues nothing more.
      uniqueIndex('message_interview_invitation_key')
        .on(t.workspaceId, t.causedBy)
        .where(sql`${t.template} = 'interview-invitation'`),
      // One automatic reminder per shared shortlist link (AIV-P1-268): its cause is the link's id.
      uniqueIndex('message_pack_reminder_key')
        .on(t.workspaceId, t.causedBy)
        .where(sql`${t.template} = 'pack-reminder'`),
      // One results email per recipient and send (AIV-P1-306): its cause is the send id made with the preview, so a double
      // click or a repeated confirm queues nothing more.
      uniqueIndex('message_pack_results_key')
        .on(t.workspaceId, t.causedBy, t.recipientHash)
        .where(sql`${t.template} = 'pack-results'`),
      // One email per person and cause for the recruiter's messages (AIV-P2-073, AIV-P2-074): a decision email's cause is
      // its pack (one per recorded decision, however often "Send" is pressed or the page reopened), a recruiter's own
      // message's the send id made with the preview. By person, not address: two people sharing one address each get theirs;
      // and by template, so a message under the same cause never takes a decision email's place.
      uniqueIndex('message_candidate_message_key')
        .on(t.workspaceId, t.causedBy, t.template, t.candidateId)
        .where(sql`${t.template} in ('decision-advance', 'decision-not-advanced', 'recruiter-message')`),
      // One workspace's recent sends, for the operator's delivery counts (AIV-P5-023): the other indexes are partial.
      index('message_workspace_created_idx').on(t.workspaceId, t.createdAt),
      // Emails not yet gone, of any age (AIV-P5-023: stuck email). Few rows: a sent one leaves the index.
      index('message_unsent_idx')
        .on(t.workspaceId)
        .where(sql`${t.status} in ('queued', 'sending')`),
      // A candidate's emails, for their timeline (AIV-P2-073: `emailsForCandidate`).
      index('message_candidate_idx')
        .on(t.workspaceId, t.candidateId)
        .where(sql`${t.candidateId} is not null`),
      // One reminder per scorecard (AIV-P1-312): its cause is the interview's id.
      uniqueIndex('message_scorecard_reminder_key')
        .on(t.workspaceId, t.causedBy)
        .where(sql`${t.template} = 'scorecard-reminder'`),
      // One "a candidate answered" email per evidence request (AIV-P2-163): its cause is the request's id.
      uniqueIndex('message_evidence_request_answered_key')
        .on(t.workspaceId, t.causedBy)
        .where(sql`${t.template} = 'evidence-request-answered'`),
      // One "something needs you" email per in-app notification (AIV-P2-183): its cause is that row's id, so a second
      // sweep, or an overlapping worker revision, queues nothing more.
      uniqueIndex('message_needs_you_key')
        .on(t.workspaceId, t.causedBy)
        .where(sql`${t.template} = 'needs-you'`),
      // One email per operator and thing that waits, and one summary per operator and day (AIV-P2-231): its cause is the
      // workspace, the request or the day's id, so a second sweep or an overlapping worker revision queues nothing more.
      uniqueIndex('message_operator_bell_key')
        .on(t.workspaceId, t.template, t.causedBy, t.recipientHash)
        .where(sql`${t.template} in ('operator-waiting', 'operator-summary')`),
      // One visitor's team-inbox emails in the last hour (AIV-P5-014: `queueTeamEmail`'s limit).
      index('message_sender_idx')
        .on(t.workspaceId, t.senderHash, t.createdAt)
        .where(sql`${t.senderHash} is not null`),
      tenantPolicy('message_tenant_isolation', t.workspaceId),
      jobScopePolicy('message_job_scope', t.jobId),
      pgPolicy('message_delivery_report_read', { for: 'select', to: 'aivera_app', using: namedProviderId }),
      pgPolicy('message_delivery_report_mark', {
        for: 'update',
        to: 'aivera_app',
        using: namedProviderId,
        withCheck: namedProviderId,
      }),
    ],
  )
  .enableRLS();

/**
 * A member's in-app notifications (AIV-P2-179, ADR-028): opaque ids and a count only, never a name or message text. One
 * open row (not cleared, not closed) per member and group, which later events add to. The tenant policy keeps a
 * workspace's rows; the use cases keep each member to their own.
 */
export const notification = notifications
  .table(
    'notification',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      userId: uuid('user_id').notNull(),
      kind: text({ enum: NOTIFICATION_KINDS }).notNull(),
      subject: text({ enum: SUBJECT_NAMES }).notNull(),
      groupKey: text('group_key').notNull(),
      count: integer().notNull(),
      jobId: uuid('job_id'),
      /** Only while every event in the row is about this person; erasing them deletes the row. */
      candidateId: uuid('candidate_id'),
      refId: uuid('ref_id'),
      createdAt: timestamp('created_at', tz).notNull(),
      /** The last event added: the list's order and the 90 days it is kept (ADR-028 point 7). */
      updatedAt: timestamp('updated_at', tz).notNull(),
      seenAt: timestamp('seen_at', tz),
      clearedAt: timestamp('cleared_at', tz),
      closedAt: timestamp('closed_at', tz),
      /** When the "needs you" email told the member (AIV-P2-183): not again until something new is added. */
      emailedAt: timestamp('emailed_at', tz),
      /** When the subject's own email (`SPOKEN_BY`) was queued for what the row holds: no second one is sent. */
      ownEmailAt: timestamp('own_email_at', tz),
      /** A new id for each thing added: the cause of the one "needs you" email that may tell it. */
      tellingId: uuid('telling_id').notNull().defaultRandom(),
      /** When its button was pressed (AIV-P2-191): counted once. */
      pressedAt: timestamp('pressed_at', tz),
      /** The operator's wording in force when it was stored (AIV-P2-192); null for the app's own words. */
      wordingId: uuid('wording_id'),
    },
    (t) => [
      check('notification_kind_check', sql`${t.kind} in ('good_to_know', 'needs_you', 'act_now')`),
      check('notification_count_check', sql`${t.count} > 0`),
      uniqueIndex('notification_open_group_key')
        .on(t.workspaceId, t.userId, t.groupKey)
        .where(sql`${t.clearedAt} is null and ${t.closedAt} is null`),
      index('notification_user_idx').on(t.workspaceId, t.userId, t.updatedAt),
      index('notification_candidate_idx')
        .on(t.workspaceId, t.candidateId)
        .where(sql`${t.candidateId} is not null`),
      tenantPolicy('notification_tenant_isolation', t.workspaceId),
      jobScopePolicy('notification_job_scope', t.jobId),
    ],
  )
  .enableRLS();

/**
 * What a member chose to be told and when (AIV-P2-182): one row per member and workspace, none until they change
 * something. The checks keep "Sign-in and security" out of both lists, so it cannot be turned off.
 */
const subjects = sql.raw(`array['${CHOICE_SUBJECTS.join("', '")}']::text[]`);
export const choice = notifications
  .table(
    'choice',
    {
      workspaceId: uuid('workspace_id').notNull(),
      userId: uuid('user_id').notNull(),
      appOff: text('app_off', { enum: CHOICE_SUBJECTS }).array().notNull(),
      emailOff: text('email_off', { enum: CHOICE_SUBJECTS }).array().notNull(),
      quiet: boolean().notNull(),
      digest: boolean().notNull(),
      updatedAt: timestamp('updated_at', tz).notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.userId] }),
      check('choice_app_off_check', sql`${t.appOff} <@ ${subjects}`),
      check('choice_email_off_check', sql`${t.emailOff} <@ ${subjects}`),
      tenantPolicy('choice_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

/**
 * A candidate's own notifications (AIV-P2-193, ADR-028): keyed on the account, never a workspace. Ids, times and a key
 * only; the words are built when a row is read.
 */
export const candidateNotification = notifications
  .table(
    'candidate_notification',
    {
      id: uuid().primaryKey(),
      accountId: uuid('account_id').notNull(),
      key: text().notNull(),
      subject: text({ enum: CANDIDATE_SUBJECTS }).notNull(),
      kind: text({ enum: NOTIFICATION_KINDS }).notNull(),
      /** The intake application and the request or question it is about: opaque ids. */
      applicationId: uuid('application_id'),
      refId: uuid('ref_id'),
      version: text().notNull(),
      changed: boolean().notNull().default(false),
      updatedAt: timestamp('updated_at', tz).notNull(),
      seenAt: timestamp('seen_at', tz),
      clearedAt: timestamp('cleared_at', tz),
      wordingId: uuid('wording_id'),
    },
    (t) => [
      uniqueIndex('candidate_notification_key').on(t.accountId, t.key),
      candidateAccountPolicy('candidate_notification_owner_isolation', t.accountId),
    ],
  )
  .enableRLS();

/** An account's "Email" switches (AIV-P2-193); a subject with no row has its default. */
export const candidateChoice = notifications
  .table(
    'candidate_choice',
    {
      accountId: uuid('account_id').notNull(),
      subject: text({ enum: SWITCHABLE }).notNull(),
      email: boolean().notNull(),
      updatedAt: timestamp('updated_at', tz).notNull(),
    },
    (t) => [
      primaryKey({ name: 'candidate_choice_pkey', columns: [t.accountId, t.subject] }),
      candidateAccountPolicy('candidate_choice_owner_isolation', t.accountId),
    ],
  )
  .enableRLS();

// Which accounts hold notifications, so the retention pass can scope itself to each (as support.request_index). A
// platform table: opaque account ids only (tenancy.test.ts GLOBAL_TABLES).
export const candidateInboxIndex = notifications.table('candidate_inbox', {
  accountId: uuid('account_id').primaryKey(),
});

/**
 * A workspace's copy of "this person turned these emails off", for the worker to read when an email goes (AIV-P2-193):
 * the workspace's own candidate id and a subject, never an account id (ADR-009).
 */
export const candidateMute = notifications
  .table(
    'candidate_mute',
    {
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      subject: text({ enum: SWITCHABLE }).notNull(),
    },
    (t) => [
      primaryKey({ name: 'candidate_mute_pkey', columns: [t.workspaceId, t.candidateId, t.subject] }),
      tenantPolicy('candidate_mute_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// The operator's messages and the automatic rules (AIV-P2-190 to AIV-P2-192). Platform tables (ADR-028 point 2): operator
// text, counts and opaque ids, no personal data (tenancy.test.ts GLOBAL_TABLES).
export const broadcast = notifications.table(
  'broadcast',
  {
    id: uuid().primaryKey(),
    title: text().notNull(),
    body: text().notNull(),
    button: text().notNull(),
    target: text({ enum: TARGET_KEYS }).notNull(),
    kind: text({ enum: NOTIFICATION_KINDS }).notNull(),
    roles: text({ enum: AUDIENCE_ROLES }).array().notNull(),
    scope: text({ enum: SCOPES }).notNull(),
    problemId: uuid('problem_id'),
    workspaceIds: uuid('workspace_ids').array().notNull(),
    service: boolean().notNull(),
    sendAt: timestamp('send_at', tz).notNull(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', tz).notNull(),
    /** Set when the worker takes it: from then on it cannot be changed. */
    startedAt: timestamp('started_at', tz),
    finishedAt: timestamp('finished_at', tz),
    endedAt: timestamp('ended_at', tz),
    /** Grown past what one operator may send before its first delivery: it waits to be changed or ended. */
    heldAt: timestamp('held_at', tz),
    /** How many people it was for when it was confirmed, then counts only of what happened. Never who. */
    expectedCount: integer('expected_count').notNull(),
    /** A second operator agreed to these words and this audience (AIV-P2-226): the worker does not hold it at 500. */
    secondPersonAgreed: boolean('second_person_agreed').notNull().default(false),
    /** The workspaces already told: not visited again when another one is retried, so a later joiner gets nothing. */
    deliveredWorkspaceIds: uuid('delivered_workspace_ids').array().notNull().default([]),
    sentCount: integer('sent_count').notNull().default(0),
    seenCount: integer('seen_count').notNull().default(0),
    pressedCount: integer('pressed_count').notNull().default(0),
  },
  (t) => [
    check('broadcast_title_check', sql`char_length(${t.title}) between 1 and ${sql.raw(String(TITLE_MAX))}`),
    check('broadcast_body_check', sql`char_length(${t.body}) between 1 and ${sql.raw(String(BODY_MAX))}`),
    check('broadcast_button_check', sql`char_length(${t.button}) between 1 and ${sql.raw(String(BUTTON_MAX))}`),
    check('broadcast_kind_check', sql`${t.kind} in ('good_to_know', 'needs_you', 'act_now')`),
    // More than 500 people is stored only as agreed by a second operator (ADR-029 point 8), whatever the code does.
    check(
      'broadcast_over_limit_agreed',
      sql`${t.expectedCount} <= ${sql.raw(String(SECOND_PERSON_OVER))} or ${t.secondPersonAgreed}`,
    ),
    index('broadcast_send_idx').on(t.sendAt),
  ],
);

/**
 * Who a message has reached: once per person, across workspaces, retries and crashes. Ids only; deleted 90 days after
 * the message went, with its notifications.
 */
export const broadcastRecipient = notifications.table(
  'broadcast_recipient',
  {
    broadcastId: uuid('broadcast_id').notNull(),
    userId: uuid('user_id').notNull(),
  },
  // SAFETY: mutation check: told every member instead of the ids this insert returns -> "tells each person once, ..." failed
  (t) => [primaryKey({ name: 'broadcast_recipient_pkey', columns: [t.broadcastId, t.userId] })],
);

/** An automatic rule an operator changed; a rule with no row is on, in the app's own words. */
export const rule = notifications.table(
  'rule',
  {
    id: uuid().primaryKey(),
    key: text({ enum: RULE_KEYS }).notNull(),
    enabled: boolean().notNull(),
    wordingId: uuid('wording_id'),
    /** When it was last turned on again: nothing that fell due while it was off is sent afterwards. */
    enabledAt: timestamp('enabled_at', tz),
    updatedAt: timestamp('updated_at', tz).notNull(),
  },
  (t) => [uniqueIndex('rule_key').on(t.key)],
);

/** Each wording ever saved, never changed: a stored notification keeps the one it was made with. */
export const wording = notifications.table(
  'wording',
  {
    id: uuid().primaryKey(),
    ruleKey: text('rule_key', { enum: RULE_KEYS }).notNull(),
    words: text().notNull(),
    createdAt: timestamp('created_at', tz).notNull(),
  },
  (t) => [check('wording_words_check', sql`char_length(${t.words}) between 1 and ${sql.raw(String(WORDS_MAX))}`)],
);

export const outbox = outboxTable(notifications);
export const inbox = inboxTable(notifications);
