import { inboxTable, outboxTable } from '@credalent/db/outbox';
import { jobScopePolicy, tenantPolicy } from '@credalent/db/tenant-policy';
import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { REMOVAL_REASONS, SOURCES, STAGES } from '../domain/application.ts';
import { ARRIVAL_STATUSES, CHANNELS, REVIEW_REASONS } from '../domain/channel.ts';
import { OUTLOOK_PROBLEMS } from '../domain/outlook.ts';
import { INVITATION_ANSWERS } from '../domain/invitation.ts';
import type { FactSources } from '../domain/practicalFacts.ts';
import { SHEET_STATUSES, type SheetMapping, type SheetRow, type SheetUnreadable } from '../domain/sheet.ts';

export const intake = pgSchema('intake');

// person_id and job_id are opaque ids of other modules' records: no foreign keys across modules (AGENTS.md 3.3).
/** The job named by its schema: the jobs module's table is never imported here (ADR-002), and it carries its own policies. */
const applicationInScope = (workspaceId: AnyPgColumn, jobId: AnyPgColumn): SQL =>
  sql`(nullif(current_setting('app.person_scope', true), '') is null or exists (select 1 from jobs.job j where j.workspace_id = ${workspaceId} and j.id = ${jobId}))`;

export const application = intake
  .table(
    'application',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      personId: uuid('person_id').notNull(),
      jobId: uuid('job_id').notNull(),
      stage: text({ enum: STAGES }).notNull(),
      // From the injected clock (AGENTS.md 3.9).
      receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
      submittedToClientAt: timestamp('submitted_to_client_at', { withTimezone: true }),
      // AIV-P2-160: arrived and not yet picked by a person, so only the CV is read. False for every row from before.
      held: boolean().notNull().default(false),
      // A removal from the job (AIV-P1-465): set together while the stage is `removed`, cleared on restore.
      removedFromStage: text('removed_from_stage', { enum: STAGES }),
      removedBy: uuid('removed_by'),
      removedAt: timestamp('removed_at', { withTimezone: true }),
      removalReason: text('removal_reason', { enum: REMOVAL_REASONS }),
      removalNote: text('removal_note'),
    },
    (t) => [
      unique('application_workspace_id_key').on(t.workspaceId, t.id),
      // One application per person per job: a second arrival adds a source instead.
      unique('application_person_job_key').on(t.workspaceId, t.personId, t.jobId),
      index('application_job_idx').on(t.workspaceId, t.jobId, t.receivedAt),
      // Must list exactly STAGES (domain/application.ts), which has no rejected stage; changing it needs a migration.
      check(
        'application_stage_check',
        sql`${t.stage} in ('new', 'first_pass_done', 'assessing', 'interview', 'in_process', 'in_pool', 'withdrawn', 'round2_shortlist', 'not_advanced', 'removed')`,
      ),
      // Must list exactly REMOVABLE and REMOVAL_REASONS: a removed application always says where it came from and why.
      check(
        'application_removal_check',
        sql`(${t.stage} = 'removed') = (${t.removedFromStage} is not null and ${t.removedBy} is not null and ${t.removedAt} is not null and ${t.removalReason} is not null)
          and (${t.removedFromStage} is null or ${t.removedFromStage} in ('new', 'first_pass_done', 'assessing'))
          and (${t.removalReason} is null or ${t.removalReason} in ('wrong_cv', 'not_suitable', 'other'))
          and (${t.removalNote} is null or ${t.stage} = 'removed')`,
      ),
      tenantPolicy('application_tenant_isolation', t.workspaceId),
      // A recruiter in a group (`app.person_scope = 'jobs'`, ADR-029 point 11) reaches an application only when they
      // see its job: the job is read under its own job-scope policy. Unset, as for everyone else, a worker and the
      // previous image, it narrows nothing (ADR-005 point 6). The repository filters by the same jobs.
      pgPolicy('application_job_scope', {
        as: 'restrictive',
        for: 'all',
        using: applicationInScope(t.workspaceId, t.jobId),
        withCheck: applicationInScope(t.workspaceId, t.jobId),
      }),
      // A second, wider rule for job-scoped members (AIV-P1-410): hiring owners too, and only through the app role.
      jobScopePolicy('application_granted_jobs', t.jobId),
    ],
  )
  .enableRLS();

// One confirmation per save of "Add applicants" (AIV-P1-104). job_id and confirmed_by are opaque ids of other modules.
export const importBatch = intake
  .table(
    'import_batches',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      jobId: uuid('job_id').notNull(),
      confirmedBy: uuid('confirmed_by').notNull(),
      confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull(),
      wordingKey: text('wording_key').notNull(),
      wordingVersion: text('wording_version').notNull(),
      cvs: integer().notNull(),
    },
    (t) => [
      unique('import_batches_workspace_id_key').on(t.workspaceId, t.id),
      check('import_batches_cvs_check', sql`${t.cvs} >= 1`),
      tenantPolicy('import_batches_tenant_isolation', t.workspaceId),
      jobScopePolicy('import_batches_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// links, github_login and cv_hash are candidate personal data (PERSONAL_DATA_FIELDS): never log a row.
export const applicationSource = intake
  .table(
    'application_source',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      applicationId: uuid('application_id').notNull(),
      source: text({ enum: SOURCES }).notNull(),
      receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
      fileIds: uuid('file_ids').array().notNull(),
      links: text().array().notNull(),
      githubLogin: text('github_login'),
      cvHash: text('cv_hash'),
      // Null for an arrival with no confirmed batch; the database keeps a set value pointing at this workspace's batch.
      batchId: uuid('batch_id'),
      // The apply form's random key for a careers-page arrival (AIV-P3-008); unique per workspace, so one form is one application.
      applyKey: uuid('apply_key'),
      // The candidate agreed on the careers page that the hiring team may read what they sent (AIV-P3-008); the worker
      // reads such an arrival with no batch. Not a claim by the recruiter: only `receiveCareersApplication` sets it.
      applicantConsented: boolean('applicant_consented').notNull().default(false),
      // The member who added the link by hand (AIV-P1-469); null for every other arrival. An opaque user id.
      addedBy: uuid('added_by'),
    },
    (t) => [
      foreignKey({
        name: 'application_source_batch_fk',
        columns: [t.workspaceId, t.batchId],
        foreignColumns: [importBatch.workspaceId, importBatch.id],
      }),
      // Includes the workspace, so a source cannot point at another workspace's application (FK checks skip RLS).
      foreignKey({
        name: 'application_source_application_fk',
        columns: [t.workspaceId, t.applicationId],
        foreignColumns: [application.workspaceId, application.id],
      }),
      // One apply form is one application: a second send of the same key is refused (nulls are distinct).
      unique('application_source_apply_key_key').on(t.workspaceId, t.applyKey),
      index('application_source_application_idx').on(t.workspaceId, t.applicationId),
      // Must list exactly SOURCES (domain/application.ts); changing it needs a new migration.
      check(
        'application_source_source_check',
        sql`${t.source} in ('linkedin', 'careers_page', 'referral', 'email', 'whatsapp', 'recruiter', 'spreadsheet', 'invited', 'api', 'outlook')`,
      ),
      tenantPolicy('application_source_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A CSV or Excel import in progress (AIV-P1-103), owned by the member who started it. file_id, job_id and created_by are
// opaque ids of other modules. headers and rows are candidate personal data (the sheet's values): never log a row.
export const sheetImport = intake
  .table(
    'sheet_imports',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      jobId: uuid('job_id').notNull(),
      fileId: uuid('file_id').notNull(),
      createdBy: uuid('created_by').notNull(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      status: text({ enum: SHEET_STATUSES }).notNull(),
      problem: text().$type<SheetUnreadable>(),
      headers: text().array(),
      mapping: jsonb().$type<SheetMapping>(),
      rows: jsonb().$type<SheetRow[]>(),
    },
    (t) => [
      // Must list exactly SHEET_STATUSES (domain/sheet.ts); changing it needs a new migration.
      check(
        'sheet_imports_status_check',
        sql`${t.status} in ('reading', 'mapping', 'fetching', 'ready', 'unreadable', 'added')`,
      ),
      tenantPolicy('sheet_imports_tenant_isolation', t.workspaceId),
      jobScopePolicy('sheet_imports_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// A recruiter's one-time CV upload link for a job (AIV-P1-231), issued to ChatGPT or Claude: only the token's hash is
// stored, so a database read never yields a working link. Used once, when its first batch is confirmed, within 30 min.
// shortcut: used and expired rows are kept (a few bytes each); prune them in a scheduled job when a workspace holds more
// than a few thousand.
export const uploadLink = intake
  .table(
    'upload_links',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      // Opaque ids: the identity module's user it was issued to, and the jobs module's job.
      userId: uuid('user_id').notNull(),
      jobId: uuid('job_id').notNull(),
      tokenHash: text('token_hash').notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      usedAt: timestamp('used_at', { withTimezone: true }),
    },
    (t) => [
      unique('upload_links_token_hash_unique').on(t.tokenHash),
      check('upload_links_token_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
      tenantPolicy('upload_links_tenant_isolation', t.workspaceId),
      jobScopePolicy('upload_links_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// An invitation to another job for someone who applied themselves (AIV-P2-023): only the token's hash, and no message or
// name. One unanswered per person and job; a new one marks the earlier `replaced`. person_id, job_id and created_by are
// opaque ids of other modules.
export const jobInvitation = intake
  .table(
    'job_invitations',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      personId: uuid('person_id').notNull(),
      jobId: uuid('job_id').notNull(),
      tokenHash: text('token_hash').notNull(),
      createdBy: uuid('created_by').notNull(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      answer: text({ enum: INVITATION_ANSWERS }),
      answeredAt: timestamp('answered_at', { withTimezone: true }),
    },
    (t) => [
      unique('job_invitations_token_hash_unique').on(t.tokenHash),
      uniqueIndex('job_invitations_open_key')
        .on(t.workspaceId, t.personId, t.jobId)
        .where(sql`${t.answer} is null`),
      // Must list exactly INVITATION_ANSWERS (domain/invitation.ts).
      check(
        'job_invitations_answer_check',
        sql`(${t.answer} is null) = (${t.answeredAt} is null) and (${t.answer} is null or ${t.answer} in ('accepted', 'declined', 'replaced'))`,
      ),
      tenantPolicy('job_invitations_tenant_isolation', t.workspaceId),
      jobScopePolicy('job_invitations_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// An application's practical facts (AIV-P2-163): one row per application, every value optional, the limits
// practicalFactsSchema's (domain/practicalFacts.ts). Edited in place: the app role may insert and update a row, never
// delete it (0021_force_rls_practical_facts.sql); it goes with its application (erasure, the demo reset) by the foreign
// key's cascade. Candidate personal data: never log a row (AGENTS.md 1.2). Never read by assessment, ranking or AI
// (`facts-not-ranking`).
export const practicalFacts = intake
  .table(
    'practical_facts',
    {
      workspaceId: uuid('workspace_id').notNull(),
      applicationId: uuid('application_id').notNull(),
      // A monthly range in integer minor units with its currency (AGENTS.md 3.8).
      salaryMinMinor: integer('salary_min_minor'),
      salaryMaxMinor: integer('salary_max_minor'),
      salaryCurrency: text('salary_currency'),
      salaryNegotiable: boolean('salary_negotiable'),
      noticeDays: integer('notice_days'),
      rightToWork: text('right_to_work'),
      location: text(),
      canWorkFromJobLocation: boolean('can_work_from_job_location'),
      shifts: text()
        .array()
        .notNull()
        .default(sql`'{}'::text[]`),
      // Who gave each value and when (source, member or candidate id, ISO time), by field name: never a value.
      sources: jsonb().$type<FactSources>().notNull().default({}),
    },
    (t) => [
      primaryKey({ name: 'practical_facts_pkey', columns: [t.workspaceId, t.applicationId] }),
      // Includes the workspace, so a row cannot point at another workspace's application (FK checks skip RLS).
      foreignKey({
        name: 'practical_facts_application_fk',
        columns: [t.workspaceId, t.applicationId],
        foreignColumns: [application.workspaceId, application.id],
      }).onDelete('cascade'),
      check('practical_facts_notice_check', sql`${t.noticeDays} between 0 and 180`),
      // All three or none (num_nonnulls, since a comparison with a null passes a CHECK); SALARY_CURRENCIES.
      check(
        'practical_facts_salary_check',
        sql`num_nonnulls(${t.salaryMinMinor}, ${t.salaryMaxMinor}, ${t.salaryCurrency}) in (0, 3) and (${t.salaryMinMinor} is null or (${t.salaryMinMinor} > 0 and ${t.salaryMinMinor} <= ${t.salaryMaxMinor} and ${t.salaryCurrency} in ('AED', 'SAR')))`,
      ),
      // RIGHT_TO_WORK.
      check('practical_facts_right_to_work_check', sql`${t.rightToWork} in ('yes', 'needs_sponsorship')`),
      check(
        'practical_facts_location_check',
        sql`${t.location} = btrim(${t.location}) and ${t.location} <> '' and char_length(${t.location}) <= 80`,
      ),
      // SHIFTS only; a CHECK takes no subquery, so each once is practicalFactsSchema's (it stores them deduplicated).
      check(
        'practical_facts_shifts_check',
        sql`${t.shifts} <@ array['day', 'evening', 'night', 'weekend']::text[] and cardinality(${t.shifts}) <= 4 and array_position(${t.shifts}, null) is null`,
      ),
      check('practical_facts_sources_check', sql`jsonb_typeof(${t.sources}) = 'object'`),
      tenantPolicy('practical_facts_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A job's channel switches (AIV-P2-167): on or off, and the standing right-to-process confirmation, kept when turned
// off. job_id and confirmed_by are opaque ids of other modules.
export const channelSwitch = intake
  .table(
    'channel_switches',
    {
      workspaceId: uuid('workspace_id').notNull(),
      jobId: uuid('job_id').notNull(),
      channel: text({ enum: CHANNELS }).notNull(),
      enabled: boolean().notNull(),
      confirmedBy: uuid('confirmed_by').notNull(),
      confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull(),
      wordingKey: text('wording_key').notNull(),
      wordingVersion: text('wording_version').notNull(),
    },
    (t) => [
      primaryKey({ name: 'channel_switches_pkey', columns: [t.workspaceId, t.jobId, t.channel] }),
      // Must list exactly CHANNELS (domain/channel.ts).
      check('channel_switches_channel_check', sql`${t.channel} in ('email', 'api', 'outlook')`),
      tenantPolicy('channel_switches_tenant_isolation', t.workspaceId),
      jobScopePolicy('channel_switches_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// One attachment that arrived by a channel (AIV-P2-167, AIV-P2-168): waiting for its scan, filed, on the Needs review
// list or dismissed. file_name is candidate personal data: never log a row (AGENTS.md 1.2). file_id, job_id and
// source_id are opaque ids.
export const channelArrival = intake
  .table(
    'channel_arrivals',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      jobId: uuid('job_id').notNull(),
      channel: text({ enum: CHANNELS }).notNull(),
      externalId: text('external_id').notNull(),
      status: text({ enum: ARRIVAL_STATUSES }).notNull(),
      reason: text({ enum: REVIEW_REASONS }),
      fileId: uuid('file_id'),
      sha256: text().notNull(),
      fileName: text('file_name'),
      fileType: text('file_type').notNull(),
      sizeBytes: integer('size_bytes').notNull(),
      receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
      acceptedAt: timestamp('accepted_at', { withTimezone: true }),
      sourceId: uuid('source_id'),
    },
    (t) => [
      // The idempotency key: one arrival per channel and sender's id.
      unique('channel_arrivals_external_key').on(t.workspaceId, t.channel, t.externalId),
      index('channel_arrivals_job_idx').on(t.workspaceId, t.jobId, t.status),
      index('channel_arrivals_accepted_idx').on(t.workspaceId, t.jobId, t.acceptedAt),
      index('channel_arrivals_file_idx').on(t.workspaceId, t.fileId),
      // Must list exactly CHANNELS, ARRIVAL_STATUSES and REVIEW_REASONS (domain/channel.ts).
      check('channel_arrivals_channel_check', sql`${t.channel} in ('email', 'api', 'outlook')`),
      check('channel_arrivals_status_check', sql`${t.status} in ('waiting', 'filed', 'review', 'dismissed')`),
      check(
        'channel_arrivals_reason_check',
        sql`(${t.status} <> 'review' or ${t.reason} is not null) and (${t.reason} is null or ${t.reason} in ('file_type', 'file_too_large', 'file_empty', 'file_rejected', 'daily_limit', 'not_filed'))`,
      ),
      tenantPolicy('channel_arrivals_tenant_isolation', t.workspaceId),
      jobScopePolicy('channel_arrivals_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// Events written in the same transaction as the change; the relay sends them to Service Bus (AIV-P0-014).
export const outbox = outboxTable(intake);

// One row per handled message and consumer: the DecisionsRecorded.v1 stage update runs once per message (AIV-P2-012).
export const inbox = inboxTable(intake);

// A member's own delegated connection to their Outlook mail (AIV-P2-173, ADR-034), one per member and workspace. Only
// the refresh token is kept, sealed (infrastructure/outlookVault.ts); null once Microsoft ended the access, so the row
// reads "Reconnect Outlook". No mail address or account name. user_id is an opaque id of the identity module.
export const outlookConnection = intake
  .table(
    'outlook_connections',
    {
      workspaceId: uuid('workspace_id').notNull(),
      userId: uuid('user_id').notNull(),
      sealedRefreshToken: text('sealed_refresh_token'),
      connectedAt: timestamp('connected_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.userId] }),
      tenantPolicy('outlook_connections_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// One job's linked Outlook folder (AIV-P2-174). folder_name is the recruiter's own text and cursor is Microsoft's link:
// never log a row (AGENTS.md 1.2).
export const outlookLink = intake
  .table(
    'outlook_links',
    {
      workspaceId: uuid('workspace_id').notNull(),
      jobId: uuid('job_id').notNull(),
      userId: uuid('user_id').notNull(),
      folderId: text('folder_id').notNull(),
      folderName: text('folder_name').notNull(),
      linkedAt: timestamp('linked_at', { withTimezone: true }).notNull(),
      cursor: text(),
      totalEmails: integer('total_emails').notNull(),
      processedEmails: integer('processed_emails').notNull(),
      importedAt: timestamp('imported_at', { withTimezone: true }),
      lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
      problem: text({ enum: OUTLOOK_PROBLEMS }),
      subscriptionId: text('subscription_id'),
      subscriptionExpiresAt: timestamp('subscription_expires_at', { withTimezone: true }),
    },
    (t) => [
      primaryKey({ name: 'outlook_links_pkey', columns: [t.workspaceId, t.jobId] }),
      // Must list exactly OUTLOOK_PROBLEMS (domain/outlook.ts).
      check(
        'outlook_links_problem_check',
        sql`${t.problem} in ('reconnect', 'folder_gone', 'unreachable', 'owner_unavailable')`,
      ),
      tenantPolicy('outlook_links_tenant_isolation', t.workspaceId),
      jobScopePolicy('outlook_links_job_scope', t.jobId),
    ],
  )
  .enableRLS();
