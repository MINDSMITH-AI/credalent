import { inboxTable, outboxTable } from '@credalent/db/outbox';
import { jobScopePolicy, candidateAccountPolicy, tenantPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  foreignKey,
  index,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { IDENTIFIER_TYPES } from '../domain/person.ts';
import { PRIVACY_KINDS, PRIVACY_STATUSES } from '../domain/privacyRequest.ts';

export const candidates = pgSchema('candidates');

// Every column but the ids, flags and time is candidate personal data (PERSONAL_DATA_FIELDS): never log a row.
// Three more policies are created by the intake module's migration 0024 (AIV-P2-219), each restrictive and for select,
// so a recruiter in a group reads a person only through an application on a job they see (`person_job_scope`), an
// identifier only of such a person (`person_identifier_job_scope`) and a note only of a job they see
// (`note_job_scope`). They read intake.application and jobs.job, which do not exist yet when this module's migrations
// run, so they cannot be declared here.
export const person = candidates
  .table(
    'person',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      displayName: text('display_name').notNull(),
      emails: text().array().notNull(),
      phones: text().array().notNull(),
      location: text(),
      // No default: every insert states it (AGENTS.md 1.1).
      synthetic: boolean().notNull(),
      mergedIntoId: uuid('merged_into_id'),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      // Put aside by a member (AIV-P2-140): hidden from the working lists, nothing else changes. `archive_reason` is a
      // person's free text about the candidate: never log it.
      archivedAt: timestamp('archived_at', { withTimezone: true }),
      archivedBy: uuid('archived_by'),
      archiveReason: text('archive_reason'),
      // When the archive a new application ended had begun, for "Was archived on 3 Dec 2026"; cleared by a member's
      // archive or restore.
      wasArchivedAt: timestamp('was_archived_at', { withTimezone: true }),
    },
    (t) => [
      unique('person_workspace_id_key').on(t.workspaceId, t.id),
      index('person_workspace_created_idx').on(t.workspaceId, t.createdAt, t.id),
      // "All people" (searchPeople) counts and pages the people who are neither merged away nor archived; the count reads
      // this index alone.
      index('person_live_idx')
        .on(t.workspaceId, t.createdAt, t.id)
        .where(sql`${t.mergedIntoId} is null and ${t.archivedAt} is null`),
      // Its search also looks in the records merged into a person, which are few.
      index('person_merged_into_idx')
        .on(t.workspaceId, t.mergedIntoId)
        .where(sql`${t.mergedIntoId} is not null`),
      // Archived means a time, a member and a reason of 1 to 500 characters, together (ARCHIVE_REASON_MAX).
      check(
        'person_archived_check',
        sql`(${t.archivedAt} is null and ${t.archivedBy} is null and ${t.archiveReason} is null) or (${t.archivedAt} is not null and ${t.archivedBy} is not null and char_length(btrim(${t.archiveReason})) between 1 and 500)`,
      ),
      tenantPolicy('person_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

export const personIdentifier = candidates
  .table(
    'person_identifier',
    {
      workspaceId: uuid('workspace_id').notNull(),
      type: text({ enum: IDENTIFIER_TYPES }).notNull(),
      // Normalised by the domain (normaliseIdentifier) before it is stored.
      value: text().notNull(),
      personId: uuid('person_id').notNull(),
    },
    (t) => [
      // Includes the workspace, so an identifier cannot point at another workspace's person (FK checks skip RLS).
      foreignKey({
        name: 'person_identifier_person_fk',
        columns: [t.workspaceId, t.personId],
        foreignColumns: [person.workspaceId, person.id],
      }),
      // One person per identifier in a workspace; the same email in another workspace is another person.
      primaryKey({ name: 'person_identifier_pkey', columns: [t.workspaceId, t.type, t.value] }),
      index('person_identifier_person_idx').on(t.workspaceId, t.personId),
      // Must list exactly IDENTIFIER_TYPES (domain/person.ts); changing it needs a new migration.
      check('person_identifier_type_check', sql`${t.type} in ('email', 'phone', 'cv_hash', 'github_login')`),
      tenantPolicy('person_identifier_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// One merge of a duplicate into the person who stays (AIV-P1-018), and its undo. `moved` holds the opaque ids each
// module moved, so an undo moves back exactly those. `reason` is a person's free text: never log a row.
export const merge = candidates
  .table(
    'merge',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      survivorId: uuid('survivor_id').notNull(),
      mergedId: uuid('merged_id').notNull(),
      reason: text().notNull(),
      automatic: boolean().notNull(),
      // The member who confirmed it; null when Credalent merged exact duplicates itself.
      mergedBy: uuid('merged_by'),
      mergedAt: timestamp('merged_at', { withTimezone: true }).notNull(),
      // From the workspace's mergeUndoDays when merged, so a later settings change applies going forward only.
      undoUntil: timestamp('undo_until', { withTimezone: true }).notNull(),
      moved: jsonb().$type<Record<string, unknown>>().notNull(),
      undoneAt: timestamp('undone_at', { withTimezone: true }),
      undoneBy: uuid('undone_by'),
      undoReason: text('undo_reason'),
    },
    (t) => [
      foreignKey({
        name: 'merge_survivor_fk',
        columns: [t.workspaceId, t.survivorId],
        foreignColumns: [person.workspaceId, person.id],
      }),
      foreignKey({
        name: 'merge_merged_fk',
        columns: [t.workspaceId, t.mergedId],
        foreignColumns: [person.workspaceId, person.id],
      }),
      // A person is merged into one other at a time.
      uniqueIndex('merge_active_key')
        .on(t.workspaceId, t.mergedId)
        .where(sql`${t.undoneAt} is null`),
      index('merge_survivor_idx').on(t.workspaceId, t.survivorId),
      check('merge_people_check', sql`${t.survivorId} <> ${t.mergedId}`),
      check('merge_reason_check', sql`btrim(${t.reason}) <> ''`),
      // Undone means a time, a person and a reason, together.
      check(
        'merge_undone_check',
        sql`(${t.undoneAt} is null) = (${t.undoneBy} is null) and (${t.undoneAt} is null) = (${t.undoReason} is null)`,
      ),
      tenantPolicy('merge_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A team note on a candidate for one job (AIV-P1-208). Not evidence: nothing that scores, ranks or calls the AI reads it.
// `body` is a person's free text about a candidate: never log a row. A deleted note keeps its row with the body cleared.
export const note = candidates
  .table(
    'note',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      // The jobs module's id: opaque, no foreign key across modules (AGENTS.md 3.3).
      jobId: uuid('job_id').notNull(),
      authorUserId: uuid('author_user_id').notNull(),
      body: text(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      deletedAt: timestamp('deleted_at', { withTimezone: true }),
    },
    (t) => [
      foreignKey({
        name: 'note_candidate_fk',
        columns: [t.workspaceId, t.candidateId],
        foreignColumns: [person.workspaceId, person.id],
      }),
      index('note_candidate_job_idx').on(t.workspaceId, t.candidateId, t.jobId, t.createdAt),
      // Live: 1 to 2,000 characters after trimming (NOTE_MAX); deleted: no body.
      check(
        'note_body_check',
        sql`(${t.deletedAt} is null and char_length(btrim(${t.body})) between 1 and 2000) or (${t.deletedAt} is not null and ${t.body} is null)`,
      ),
      tenantPolicy('note_tenant_isolation', t.workspaceId),
      jobScopePolicy('note_granted_jobs', t.jobId),
    ],
  )
  .enableRLS();

// A candidate asked, through the signed "Ask us to delete your data" link in an email, for their data to be deleted
// (AIV-P2-090): one row per candidate. No foreign key to the person: the request must outlive the erasure it asks for.
export const deletionRequest = candidates
  .table(
    'deletion_request',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
      // AIV-P1-406: the person who approved it (a member, an operator or the candidate, by opaque id; who in the audit
      // log), and when every erasure participant had reported. Nothing is erased before `approved_at`.
      approvedAt: timestamp('approved_at', { withTimezone: true }),
      // A candidate who approves their own erasure (AIV-P3-014) is recorded by their person id in this workspace.
      approvedBy: uuid('approved_by'),
      // Every record of the person at approval (AIV-P1-406): the one asked about, the record its merges lead to, and
      // every record merged into that one, through chains. Fixed then, so a participant retried after the person rows
      // went still erases them all.
      personIds: uuid('person_ids').array(),
      // AIV-P5-018: shared by the requests one account deletion recorded, one per workspace. Random: it names nobody.
      accountRequestId: uuid('account_request_id'),
      erasedAt: timestamp('erased_at', { withTimezone: true }),
      // AIV-P5-085: when an operator last ran the erasure again, for the participants that had not reported.
      erasureRerunAt: timestamp('erasure_rerun_at', { withTimezone: true }),
      // AIV-P1-404: where the operator says the request stands, who said so last and why. Once `erased_at` is set the
      // request reads as done whatever this says. `done` is only on rows from before AIV-P5-086: it erased nothing.
      status: text({ enum: ['open', 'in_progress', 'done', 'closed'] })
        .notNull()
        .default('open'),
      handledBy: uuid('handled_by'),
      handledAt: timestamp('handled_at', { withTimezone: true }),
      // Never a closed request's: that is in the workspace's deletable audit note only (AIV-P5-086).
      reason: text(),
      // AIV-P5-086: why an unapproved request ended without an erasure from here.
      closedAs: text('closed_as', { enum: ['deleted_by_hand', 'withdrawn'] }),
    },
    (t) => [
      check('deletion_request_status_check', sql`${t.status} in ('open', 'in_progress', 'done', 'closed')`),
      check(
        'deletion_request_closed_check',
        sql`(${t.status} <> 'closed' and ${t.closedAs} is null) or (${t.status} = 'closed' and ${t.closedAs} is not null and ${t.closedAs} in ('deleted_by_hand', 'withdrawn') and ${t.approvedAt} is null)`,
      ),
      check(
        'deletion_request_handled_check',
        sql`(${t.handledBy} is null and ${t.handledAt} is null and ${t.reason} is null and ${t.status} = 'open') or (${t.handledBy} is not null and ${t.handledAt} is not null and ((${t.status} = 'closed' and ${t.reason} is null) or (${t.status} <> 'closed' and ${t.reason} is not null and char_length(btrim(${t.reason})) between 1 and 1000)))`,
      ),
      uniqueIndex('deletion_request_candidate_key').on(t.workspaceId, t.candidateId),
      check('deletion_request_erased_check', sql`${t.erasedAt} is null or ${t.approvedAt} is not null`),
      tenantPolicy('deletion_request_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// The one-time code that confirms a "Delete my data" request (AIV-P1-408): one row per candidate while a code is live or
// wrong guesses are counted, deleted when the code creates the request. The code is stored as SHA-256 only.
export const deletionConfirmation = candidates
  .table(
    'deletion_confirmation',
    {
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      codeHash: text('code_hash').notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      failedAttempts: integer('failed_attempts').notNull().default(0),
      lockedUntil: timestamp('locked_until', { withTimezone: true }),
    },
    (t) => [
      primaryKey({ name: 'deletion_confirmation_pkey', columns: [t.workspaceId, t.candidateId] }),
      check('deletion_confirmation_attempts_check', sql`${t.failedAttempts} between 0 and 5`),
      tenantPolicy('deletion_confirmation_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// What each erasure participant reported for an approved deletion request (AIV-P1-406): opaque ids and row counts
// only, one row per participant, kept with the request (the operator queue, #299, reads progress per module from it).
export const erasureProgress = candidates
  .table(
    'erasure_progress',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      participant: text().notNull(),
      counts: jsonb().$type<Record<string, number>>().notNull(),
      erasedAt: timestamp('erased_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      primaryKey({ name: 'erasure_progress_pkey', columns: [t.workspaceId, t.requestId, t.participant] }),
      index('erasure_progress_participant_idx').on(t.workspaceId, t.participant),
      tenantPolicy('erasure_progress_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// Events written in the same transaction as the change; the relay sends them to Service Bus (AIV-P0-014).
export const outbox = outboxTable(candidates);

// The erasure job's handlers (AIV-P1-406), one per participant, each once per message (AIV-P0-015).
export const inbox = inboxTable(candidates);

// AIV-P5-061: one "Export my data" or "Correct my data" request, across every workspace that holds the candidate. A
// platform table with no workspace and no row-level security, as support's request index is: the console lists it, and it
// holds opaque ids, enums and times only. Nothing anyone typed: a correction's description is in the account's own
// `pending_correction` until the identity check, then in each workspace's `correction_task`.
export const privacyRequest = candidates.table(
  'privacy_request',
  {
    id: uuid().primaryKey(),
    // The candidate account, opaque. The console shows its last three characters; no recruiter read returns it.
    accountId: uuid('account_id').notNull(),
    kind: text({ enum: PRIVACY_KINDS }).notNull(),
    status: text({ enum: PRIVACY_STATUSES }).notNull(),
    // SHA-256 of the emailed link's token; the token itself is never stored.
    tokenHash: text('token_hash').notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
    lapsesAt: timestamp('lapses_at', { withTimezone: true }).notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    // Every workspace that holds the candidate, and those that have still to mark a correction done.
    workspaceIds: uuid('workspace_ids').array().notNull(),
    waitingIds: uuid('waiting_ids').array().notNull().default([]),
  },
  (t) => [
    uniqueIndex('privacy_request_token_key').on(t.tokenHash),
    // One open request of a kind per account.
    uniqueIndex('privacy_request_open_key')
      .on(t.accountId, t.kind)
      .where(sql`${t.status} not in ('done', 'lapsed', 'closed')`),
    check('privacy_request_kind_check', sql`${t.kind} in ('export', 'correct')`),
    check(
      'privacy_request_status_check',
      sql`${t.status} in ('waiting', 'verified', 'with_workspace', 'preparing', 'done', 'lapsed', 'closed')`,
    ),
  ],
);

// One workspace's part of a correction (AIV-P5-061): the candidate's description, which only that workspace's admins
// read, once an operator has sent it (`sent_at`). Deleted with the person.
export const correctionTask = candidates
  .table(
    'correction_task',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      // The person's record or records the account is linked to in this workspace.
      candidateIds: uuid('candidate_ids').array().notNull(),
      description: text().notNull(),
      requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
      sentAt: timestamp('sent_at', { withTimezone: true }),
      doneAt: timestamp('done_at', { withTimezone: true }),
      doneBy: uuid('done_by'),
    },
    (t) => [
      primaryKey({ name: 'correction_task_pkey', columns: [t.workspaceId, t.requestId] }),
      tenantPolicy('correction_task_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A correction's text between the request and its identity check (AIV-P5-061), when no workspace has it yet: the
// account's own row, under its policy. Removed at the check, when the link lapses, and with the account.
export const pendingCorrection = candidates
  .table(
    'pending_correction',
    {
      // The privacy request's id.
      id: uuid().primaryKey(),
      accountId: uuid('account_id').notNull(),
      description: text().notNull(),
    },
    (t) => [
      index('pending_correction_account_idx').on(t.accountId),
      candidateAccountPolicy('pending_correction_owner_isolation', t.accountId),
    ],
  )
  .enableRLS();
