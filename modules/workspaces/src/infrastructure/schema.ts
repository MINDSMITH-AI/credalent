import { inboxTable, outboxTable } from '@credalent/db/outbox';
import { tenantPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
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
import { ACCENTS } from '../domain/branding.ts';
import { JOB_CHOICES } from '../domain/groups.ts';
import { HAND_OVER_STATUSES } from '../domain/handOver.ts';
import { INVITATION_CHANNELS } from '../domain/invitation.ts';
import { JOIN_REQUEST_STATUSES } from '../domain/join.ts';
import { NOT_SENT_REASONS, type PreparedEmails } from '../domain/teamImport.ts';
import {
  ASSIGNABLE_ROLES,
  MEMBER_STATUSES,
  ROLES,
  WORKSPACE_STATUSES,
  WORKSPACE_TYPES,
  type PreparedInput,
} from '../domain/workspace.ts';
import { SUPPORT_ACCESS_STATUSES } from '../domain/supportAccess.ts';

export const workspaces = pgSchema('workspaces');

// A workspace's own id is its tenant key: inside withWorkspace(W) only W is visible (module README).
export const workspace = workspaces
  .table(
    'workspace',
    {
      id: uuid().primaryKey(),
      type: text({ enum: WORKSPACE_TYPES }).notNull().default('in_house'),
      name: text().notNull(),
      company: text().notNull(),
      hiringFocus: text('hiring_focus').notNull(),
      hiringFocusOther: text('hiring_focus_other'),
      synthetic: boolean().notNull().default(false),
      // Set at sign-up (AIV-P2-039), then changed only by an operator (AIV-P2-037); request contexts refuse new work
      // unless it is active.
      status: text({ enum: WORKSPACE_STATUSES }).notNull().default('active'),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
      // An operator's daily AI token budget for this workspace (AIV-P2-038); null means the platform default.
      aiDailyTokenBudget: integer('ai_daily_token_budget'),
      // AIV-P5-056: the places of a trial an operator started; read only while `trial_ends_on` has not passed.
      trialSeats: integer('trial_seats'),
      // The trial's last day (a Gulf day); null when the workspace is not on trial (AIV-P5-057). AIV-P5-056 (#1364) starts one.
      trialEndsOn: date('trial_ends_on', { mode: 'string' }),
      // Days operators added to it, 30 at most (MAX_TRIAL_EXTENSION_DAYS, domain/trial.ts).
      trialExtendedDays: integer('trial_extended_days').notNull().default(0),
    },
    (t) => [
      check('workspace_trial_extended_days_check', sql`${t.trialExtendedDays} between 0 and 30`),
      check('workspace_type_check', sql`${t.type} in ('in_house', 'agency')`),
      // Must match AI_DAILY_TOKEN_BUDGET's min and max (domain/workspace.ts); changing them needs a new migration.
      check(
        'workspace_ai_daily_token_budget_check',
        sql`${t.aiDailyTokenBudget} is null or ${t.aiDailyTokenBudget} between 100000 and 10000000`,
      ),
      check('workspace_trial_seats_check', sql`${t.trialSeats} > 0`),
      check('workspace_hiring_focus_other_check', sql`char_length(${t.hiringFocusOther}) <= 200`),
      // Must list exactly WORKSPACE_STATUSES (domain/workspace.ts); changing it needs a new migration.
      check('workspace_status_check', sql`${t.status} in ('active', 'suspended', 'pending_approval', 'rejected')`),
      tenantPolicy('workspace_tenant_isolation', t.id),
    ],
  )
  .enableRLS();

export const member = workspaces
  .table(
    'member',
    {
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      // Opaque id of the identity module's user (ADR-004 6: no foreign key across modules).
      userId: uuid('user_id').notNull(),
      role: text({ enum: ROLES }).notNull(),
      status: text({ enum: MEMBER_STATUSES }).notNull(),
      // The job title shown in the app ("CPO, Payments"), from the invitation (AIV-P1-003); null when none was given.
      title: text(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.userId] }),
      // Must list exactly ROLES and MEMBER_STATUSES (domain/workspace.ts); changing either needs a new migration.
      check('member_role_check', sql`${t.role} in ('owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer')`),
      check('member_status_check', sql`${t.status} in ('invited', 'active', 'paused', 'removed')`),
      // SAFETY: one active owner per workspace (ADR-029 point 10), whatever the code does.
      uniqueIndex('member_one_owner')
        .on(t.workspaceId)
        .where(sql`${t.role} = 'owner' and ${t.status} = 'active'`),
      tenantPolicy('member_tenant_isolation', t.workspaceId),
      // The named cross-workspace read (ADR-005 point 4, AIV-P2-060): read-only, the rows of the user the transaction
      // names in `app.user_id`, set only by listOwnMemberships in its own transaction (tenancy.test.ts).
      pgPolicy('member_own_read', {
        for: 'select',
        to: 'aivera_app',
        using: sql`${t.userId} = nullif(current_setting('app.user_id', true), '')::uuid`,
      }),
    ],
  )
  .enableRLS();

// The user's active workspace, held server-side because the session cookie holds only the user id (ADR-009).
// Keyed on the user, not workspace-owned, so no tenant policy: it is read before any workspace is open and holds two
// opaque ids. The request context re-checks membership on every request, so a stale row grants nothing.
// Deleting a workspace clears these rows first (deleteWorkspace, used only by the synthetic purge).
export const activeWorkspace = workspaces.table('active_workspace', {
  userId: uuid('user_id').primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspace.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// The platform list of workspaces for the operator console (ADR-012 point 6): the opaque id and created date only,
// nothing a tenant wrote, so like active_workspace it has no tenant policy (tenancy.test.ts GLOBAL_TABLES). Written with
// the workspace (insertWorkspace) and deleted with it (deleteWorkspace). Each workspace's facts are read inside
// withWorkspace(<that workspace>), under its tenant policies.
export const directory = workspaces.table('directory', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspace.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

// An agency's client (ADR-005 point 6). Only an agency workspace adds them (enforced in the use case under a lock on the
// workspace row). Never deleted, only archived, so old jobs and audit entries keep resolving; the synthetic demo purge is the exception.
export const client = workspaces
  .table(
    'client',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      name: text().notNull(),
      archivedAt: timestamp('archived_at', { withTimezone: true }),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      uniqueIndex('client_workspace_name_idx').on(t.workspaceId, sql`lower(${t.name})`),
      // The target of job_grant's composite key, so a grant can only name a client of its own workspace.
      unique('client_workspace_id_key').on(t.workspaceId, t.id),
      check('client_name_check', sql`btrim(${t.name}) <> ''`),
      tenantPolicy('client_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A hiring owner's or interviewer's access to one job, or to all of one client's jobs. Job ids are opaque ids of the
// jobs module (no foreign key across modules, ADR-004 6); clients and members are keyed with the workspace, so a grant
// never reaches another workspace's client or member even though key checks bypass row-level security.
export const jobGrant = workspaces
  .table(
    'job_grant',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      userId: uuid('user_id').notNull(),
      jobId: uuid('job_id'),
      clientId: uuid('client_id'),
      grantedBy: uuid('granted_by').notNull(),
      grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      foreignKey({ columns: [t.workspaceId, t.userId], foreignColumns: [member.workspaceId, member.userId] }),
      foreignKey({ columns: [t.workspaceId, t.clientId], foreignColumns: [client.workspaceId, client.id] }),
      check('job_grant_target_check', sql`(${t.jobId} is null) <> (${t.clientId} is null)`),
      unique('job_grant_member_target_key').on(t.workspaceId, t.userId, t.jobId, t.clientId).nullsNotDistinct(),
      tenantPolicy('job_grant_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// An invitation to join the workspace (AIV-P1-003). Only the SHA-256 of the link's token is stored. Job ids are opaque
// jobs-module ids; accepting turns them and the client ids into job grants. Kept after it is accepted or revoked, so
// the audit trail resolves.
export const invitation = workspaces
  .table(
    'invitation',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      email: text().notNull(),
      // The invitee's name as typed (AIV-P1-280); rows from before the column have none.
      name: text(),
      role: text({ enum: ASSIGNABLE_ROLES }).notNull(),
      title: text(),
      jobIds: uuid('job_ids')
        .array()
        .notNull()
        .default(sql`'{}'`),
      clientIds: uuid('client_ids')
        .array()
        .notNull()
        .default(sql`'{}'`),
      tokenHash: text('token_hash').notNull().unique(),
      // How the link reached the invitee (AIV-P1-205); rows from before the column were all emailed.
      channel: text({ enum: INVITATION_CHANNELS }).notNull().default('email'),
      invitedBy: uuid('invited_by').notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      acceptedAt: timestamp('accepted_at', { withTimezone: true }),
      revokedAt: timestamp('revoked_at', { withTimezone: true }),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
      // "A few words, if you like" from the inviter (AIV-P2-209), shown in the email and on the join page; null when none.
      words: text(),
      // The key of the "Add people" send that made it (AIV-P2-209): a second send with the key makes nothing.
      requestKey: uuid('request_key'),
      // The group the invitee joins as they accept (AIV-P2-216).
      // shortcut: an image from before this column accepts the invitation and skips the group; after rolling back past it,
      // revoke the open invitations that name a group (ADR-029, "Settled while building the groups screen", point 1).
      groupId: uuid('group_id'),
    },
    (t) => [
      // Deleting a group revokes its open invitations first (`endGroupInvitations`). The migration names the one column
      // to empty, ON DELETE SET NULL (group_id), which Drizzle cannot write: `workspace_id` is never null.
      foreignKey({
        name: 'invitation_group_fk',
        columns: [t.workspaceId, t.groupId],
        foreignColumns: [workGroup.workspaceId, workGroup.id],
      }).onDelete('set null'),
      index('invitation_group_idx').on(t.workspaceId, t.groupId),
      // Must match INVITATION_WORDS_MAX.
      check('invitation_words_check', sql`char_length(${t.words}) <= 500`),
      uniqueIndex('invitation_request_key')
        .on(t.workspaceId, t.requestKey, t.email)
        .where(sql`${t.requestKey} is not null`),
      // Must list exactly INVITATION_CHANNELS.
      check('invitation_channel_check', sql`${t.channel} in ('email', 'link')`),
      // Must list exactly ASSIGNABLE_ROLES: nobody is invited as the owner (ADR-029 point 10).
      check('invitation_role_check', sql`${t.role} in ('admin', 'recruiter', 'hiring_owner', 'interviewer')`),
      // Hiring owners and interviewers name at least one job or client; admins and recruiters none (assertAccessFitsRole).
      check(
        'invitation_access_check',
        sql`(${t.role} in ('hiring_owner', 'interviewer')) = (cardinality(${t.jobIds}) + cardinality(${t.clientIds}) > 0)`,
      ),
      tenantPolicy('invitation_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// Input plus output AI tokens a workspace spent on one UTC day (AIV-P0-033): the store behind @credalent/ai's daily
// budget, shared by every web replica and the worker. Read and written only through AiTokenBudget (ADR-006 point 2).
export const aiTokenUsage = workspaces
  .table(
    'ai_token_usage',
    {
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      usageDay: date('usage_day', { mode: 'string' }).notNull(),
      tokens: bigint({ mode: 'number' }).notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.usageDay] }),
      check('ai_token_usage_tokens_check', sql`${t.tokens} >= 0`),
      tenantPolicy('ai_token_usage_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

const count = (name: string) => bigint(name, { mode: 'number' }).notNull().default(0);

// The AI ledger (AIV-P2-252, ADR-006 point 2): each request's counts summed per workspace, UTC day, task, template
// version and deployment, for the operator console (ADR-012). Counts only: no job, candidate, application, member or
// text. Written only through AiCallLedger; nothing that assesses or ranks reads it (rule `ai-ledger-not-ranking`).
export const aiCallDay = workspaces
  .table(
    'ai_call_day',
    {
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      usageDay: date('usage_day', { mode: 'string' }).notNull(),
      task: text().notNull(),
      // Without a catalogue's version; a fallback has no version or deployment: `none`.
      templateVersion: text('template_version').notNull(),
      deployment: text().notNull(),
      requests: count('requests'),
      answers: count('answers'),
      answered: count('answered'),
      rejectedSchema: count('rejected_schema'),
      rejectedCitation: count('rejected_citation'),
      secondAsks: count('second_asks'),
      droppedCitations: count('dropped_citations'),
      wrongLines: count('wrong_lines'),
      contentFiltered: count('content_filtered'),
      budgetRefused: count('budget_refused'),
      unavailable: count('unavailable'),
      tooLong: count('too_long'),
      fallbacks: count('fallbacks'),
      inputTokens: count('input_tokens'),
      cachedInputTokens: count('cached_input_tokens'),
      // The input of the answers that reported a cached count, so the cached share is of those alone.
      cacheReportedInputTokens: count('cache_reported_input_tokens'),
      outputTokens: count('output_tokens'),
      // USD micros from list prices: an estimate, never billing.
      costMicros: count('cost_micros'),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.usageDay, t.task, t.templateVersion, t.deployment] }),
      check(
        'ai_call_day_counts_check',
        sql`least(${t.requests}, ${t.answers}, ${t.answered}, ${t.rejectedSchema}, ${t.rejectedCitation}, ${t.secondAsks}, ${t.droppedCitations}, ${t.wrongLines}, ${t.contentFiltered}, ${t.budgetRefused}, ${t.unavailable}, ${t.tooLong}, ${t.fallbacks}, ${t.inputTokens}, ${t.cachedInputTokens}, ${t.cacheReportedInputTokens}, ${t.outputTokens}, ${t.costMicros}) >= 0`,
      ),
      check(
        'ai_call_day_cached_check',
        sql`${t.cachedInputTokens} <= ${t.cacheReportedInputTokens} and ${t.cacheReportedInputTokens} <= ${t.inputTokens}`,
      ),
      tenantPolicy('ai_call_day_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A workspace's settings (AIV-P1-051): one row, written on the first change; no row means every default. The value is
// validated by settingsSchema (domain/settings.ts) on every write and read.
export const settings = workspaces
  .table(
    'settings',
    {
      workspaceId: uuid('workspace_id')
        .primaryKey()
        .references(() => workspace.id),
      value: jsonb().$type<Record<string, unknown>>().notNull(),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
      // Opaque id of the identity module's user who last changed a value.
      updatedBy: uuid('updated_by').notNull(),
    },
    (t) => [
      check('settings_value_check', sql`jsonb_typeof(${t.value}) = 'object'`),
      tenantPolicy('settings_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A workspace's branding (AIV-P2-077, ADR-016): one row, written on the first save; no row means the default accent and
// no logo. The name is the workspace's own (workspace.name). The logo is an opaque files-module id, never a foreign key.
export const branding = workspaces
  .table(
    'branding',
    {
      workspaceId: uuid('workspace_id')
        .primaryKey()
        .references(() => workspace.id),
      accent: text({ enum: ACCENTS }).notNull(),
      logoFileId: uuid('logo_file_id'),
      // The agency's own colour as `#RRGGBB` (ADR-016 point 8); null keeps the named accent.
      brandColor: text('brand_color'),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
      // Opaque id of the identity module's user who last saved it.
      updatedBy: uuid('updated_by').notNull(),
    },
    (t) => [
      // Must list exactly ACCENTS (domain/branding.ts); changing them needs a new migration.
      check('branding_accent_check', sql`${t.accent} in ('teal', 'ink', 'mulberry', 'amber')`),
      check('branding_brand_color_check', sql`${t.brandColor} is null or ${t.brandColor} ~ '^#[0-9A-F]{6}$'`),
      tenantPolicy('branding_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A write tool's preview awaiting its confirm call (AIV-P1-230, ADR-021 point 3): the member, the tool and a hash of the
// validated input. Used once, within 10 minutes; `used_at` is set in the change's transaction.
// shortcut: used and expired rows are kept (deleted with the workspace); a used one's input keeps only the assistant's
// name, but one never confirmed keeps the recruiter's typed reason until the person is erased. Prune expired rows in a
// scheduled job when a retention rule needs it or a workspace holds more than a few thousand.
export const connectorConfirmation = workspaces
  .table(
    'connector_confirmations',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      // Opaque id of the identity module's user who asked for the preview.
      userId: uuid('user_id').notNull(),
      tool: text().notNull(),
      inputHash: text('input_hash').notNull(),
      // Only for a tool a person confirms in Credalent (AIV-P1-548), which applies it from here: the assistant and the
      // tool's validated fields. Opaque ids and what the recruiter typed, never candidate data; erased with the person.
      input: jsonb().$type<PreparedInput>(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      usedAt: timestamp('used_at', { withTimezone: true }),
    },
    (t) => [tenantPolicy('connector_confirmations_tenant_isolation', t.workspaceId)],
  )
  .enableRLS();

// Requests for, and grants of, time-limited support access (AIV-P5-060, ADR-030). The operator's and the admin's ids are
// identity users; `support_request_id` is the support module's opaque id (no foreign key across modules).
export const supportAccess = workspaces
  .table(
    'support_access',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      operatorId: uuid('operator_id').notNull(),
      reason: text().notNull(),
      supportRequestId: uuid('support_request_id'),
      status: text({ enum: SUPPORT_ACCESS_STATUSES }).notNull(),
      requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      answeredBy: uuid('answered_by'),
      answeredAt: timestamp('answered_at', { withTimezone: true }),
      endedBy: uuid('ended_by'),
      endedAt: timestamp('ended_at', { withTimezone: true }),
    },
    (t) => [
      // Must list exactly SUPPORT_ACCESS_STATUSES (domain/supportAccess.ts).
      check('support_access_status_check', sql`${t.status} in ('requested', 'approved', 'refused', 'ended', 'lapsed')`),
      check('support_access_reason_check', sql`char_length(${t.reason}) between 1 and 500`),
      // An approval always names who gave it and when.
      check(
        'support_access_approval_check',
        sql`${t.status} <> 'approved' or (${t.answeredBy} is not null and ${t.answeredAt} is not null)`,
      ),
      // One open request or grant per workspace, also when two operators ask at once.
      uniqueIndex('support_access_open_idx')
        .on(t.workspaceId)
        .where(sql`${t.status} in ('requested', 'approved')`),
      index('support_access_workspace_idx').on(t.workspaceId, t.requestedAt),
      tenantPolicy('support_access_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// The workspace's one hand-over request (AIV-P2-206, ADR-029 point 10): the owner who asked, the admin asked, and when
// they said yes, which starts the old owner's 7 days to undo. Two opaque user ids; the history is the audit log.
export const handOver = workspaces
  .table(
    'hand_over',
    {
      workspaceId: uuid('workspace_id')
        .primaryKey()
        .references(() => workspace.id),
      fromUserId: uuid('from_user_id').notNull(),
      toUserId: uuid('to_user_id').notNull(),
      status: text({ enum: HAND_OVER_STATUSES }).notNull(),
      acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    },
    (t) => [
      // Must list exactly HAND_OVER_STATUSES (domain/handOver.ts); changing them needs a new migration.
      check('hand_over_status_check', sql`${t.status} in ('asked', 'accepted', 'ended')`),
      check('hand_over_accepted_check', sql`(${t.status} = 'accepted') = (${t.acceptedAt} is not null)`),
      tenantPolicy('hand_over_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// The workspace's one change of owner that two operators agreed to (AIV-P2-205, ADR-029 points 6 and 10): the owner it
// would replace, the admin who would become the owner, the two operators and when the worker may apply it. Opaque ids
// only; the reason is the audit entry's note and the history is the audit log. The row goes when it is applied, stopped
// or cancelled.
export const ownerChange = workspaces
  .table(
    'owner_change',
    {
      workspaceId: uuid('workspace_id')
        .primaryKey()
        .references(() => workspace.id),
      fromUserId: uuid('from_user_id').notNull(),
      toUserId: uuid('to_user_id').notNull(),
      askedBy: uuid('asked_by').notNull(),
      agreedBy: uuid('agreed_by').notNull(),
      applyAt: timestamp('apply_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      // The second person, in the database too: no row is stored by one operator alone.
      check('owner_change_two_people_check', sql`${t.askedBy} <> ${t.agreedBy}`),
      tenantPolicy('owner_change_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// Groups (AIV-P2-214, ADR-029 point 11): people, one leader, and an agency's clients or an in-house team's jobs. Every
// row is keyed with the workspace, so none can name another workspace's member, client or group even though key checks
// bypass row-level security. Job ids are opaque ids of the jobs module (no foreign key across modules, ADR-004 6).
export const workGroup = workspaces
  .table(
    'work_group',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      name: text().notNull(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      uniqueIndex('work_group_workspace_name_idx').on(t.workspaceId, sql`lower(${t.name})`),
      // The target of the composite keys below.
      unique('work_group_workspace_id_key').on(t.workspaceId, t.id),
      check('work_group_name_check', sql`char_length(btrim(${t.name})) between 1 and 80`),
      tenantPolicy('work_group_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

const inGroup = (t: { workspaceId: AnyPgColumn; groupId: AnyPgColumn }) =>
  foreignKey({ columns: [t.workspaceId, t.groupId], foreignColumns: [workGroup.workspaceId, workGroup.id] }).onDelete(
    'cascade',
  );

// A person may be in several groups. The leader is a member's flag, so a leader is always a member, and one per group.
export const workGroupMember = workspaces
  .table(
    'work_group_member',
    {
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      groupId: uuid('group_id').notNull(),
      userId: uuid('user_id').notNull(),
      leader: boolean().notNull().default(false),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.groupId, t.userId] }),
      inGroup(t),
      foreignKey({ columns: [t.workspaceId, t.userId], foreignColumns: [member.workspaceId, member.userId] }),
      uniqueIndex('work_group_member_leader_idx')
        .on(t.workspaceId, t.groupId)
        .where(sql`${t.leader}`),
      index('work_group_member_user_idx').on(t.workspaceId, t.userId),
      tenantPolicy('work_group_member_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A client is in at most one group, so in an agency a job follows its client's group.
export const workGroupClient = workspaces
  .table(
    'work_group_client',
    {
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      groupId: uuid('group_id').notNull(),
      clientId: uuid('client_id').notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.clientId] }),
      inGroup(t),
      foreignKey({ columns: [t.workspaceId, t.clientId], foreignColumns: [client.workspaceId, client.id] }),
      index('work_group_client_group_idx').on(t.workspaceId, t.groupId),
      tenantPolicy('work_group_client_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A job is in at most one group.
export const workGroupJob = workspaces
  .table(
    'work_group_job',
    {
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      groupId: uuid('group_id').notNull(),
      jobId: uuid('job_id').notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.jobId] }),
      inGroup(t),
      index('work_group_job_group_idx').on(t.workspaceId, t.groupId),
      tenantPolicy('work_group_job_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// An admin's choice for one recruiter on one job (AIV-P2-215): no row means the group decides. A table of its own, not
// job_grant: a "Not on it" row must never read as a grant.
export const recruiterJob = workspaces
  .table(
    'recruiter_job',
    {
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id),
      userId: uuid('user_id').notNull(),
      jobId: uuid('job_id').notNull(),
      choice: text({ enum: JOB_CHOICES }).notNull(),
      setBy: uuid('set_by').notNull(),
      setAt: timestamp('set_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.userId, t.jobId] }),
      foreignKey({ columns: [t.workspaceId, t.userId], foreignColumns: [member.workspaceId, member.userId] }),
      // Must list exactly JOB_CHOICES (domain/groups.ts); changing them needs a new migration.
      check('recruiter_job_choice_check', sql`${t.choice} in ('hidden', 'look', 'work')`),
      tenantPolicy('recruiter_job_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// "Let colleagues join by themselves" (AIV-P2-218): a row while it is on, no row while it is off. The domain is the one
// of the admin who turned it on, from their verified email. Both tables go with the workspace (cascade).
export const joinDomain = workspaces
  .table(
    'join_domain',
    {
      workspaceId: uuid('workspace_id')
        .primaryKey()
        .references(() => workspace.id, { onDelete: 'cascade' }),
      domain: text().notNull(),
      turnedOnBy: uuid('turned_on_by').notNull(),
      turnedOnAt: timestamp('turned_on_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      index('join_domain_domain_idx').on(t.domain),
      check('join_domain_domain_check', sql`${t.domain} <> '' and ${t.domain} = lower(${t.domain})`),
      tenantPolicy('join_domain_tenant_isolation', t.workspaceId),
      // The named cross-workspace read (ADR-005 point 4): read-only, the rows of the one domain the transaction names in
      // `app.join_domain`, set only by workspacesOpenTo in its own transaction (tenancy.test.ts).
      pgPolicy('join_domain_own_read', {
        for: 'select',
        to: 'aivera_app',
        using: sql`${t.domain} = nullif(current_setting('app.join_domain', true), '')`,
      }),
    ],
  )
  .enableRLS();

// A person's request to join (AIV-P2-218): two opaque ids and times, never an email or a name. One past `expires_at` has
// lapsed; asking again renews it. Kept after it is answered, as an invitation is.
export const joinRequest = workspaces
  .table(
    'join_request',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => workspace.id, { onDelete: 'cascade' }),
      userId: uuid('user_id').notNull(),
      status: text({ enum: JOIN_REQUEST_STATUSES }).notNull().default('open'),
      askedAt: timestamp('asked_at', { withTimezone: true }).notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      answeredBy: uuid('answered_by'),
      answeredAt: timestamp('answered_at', { withTimezone: true }),
    },
    (t) => [
      // Must list exactly JOIN_REQUEST_STATUSES (domain/join.ts); changing them needs a new migration.
      check('join_request_status_check', sql`${t.status} in ('open', 'accepted', 'declined', 'ended')`),
      // An answer always names who gave it and when.
      check(
        'join_request_answer_check',
        sql`(${t.status} = 'open') = (${t.answeredBy} is null) and (${t.status} = 'open') = (${t.answeredAt} is null)`,
      ),
      // One open request per person and workspace, also when two are sent at once.
      uniqueIndex('join_request_one_open')
        .on(t.workspaceId, t.userId)
        .where(sql`${t.status} = 'open'`),
      tenantPolicy('join_request_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// "Add many at once" (AIV-P2-210, AIV-P2-211): the workspace's one list of new people being checked. Names and emails of
// employees: read by the owner and admins only, never logged, and deleted 30 days after `kept_since`. The uploaded file
// itself is never kept.
export const teamImport = workspaces
  .table(
    'team_import',
    {
      workspaceId: uuid('workspace_id')
        .primaryKey()
        .references(() => workspace.id),
      // The list's own id: bringing another file makes a new one, so an old page or message never changes the new list.
      id: uuid().notNull(),
      fileName: text('file_name').notNull(),
      /** When the list was brought, last sent from or places were asked for; the 30 days count from it. */
      keptSince: timestamp('kept_since', { withTimezone: true }).notNull(),
      // The send in progress or the last one: who confirmed it, when, and how many it has invited.
      sentBy: uuid('sent_by'),
      sentAt: timestamp('sent_at', { withTimezone: true }),
      sentTotal: integer('sent_total').notNull().default(0),
      sentCount: integer('sent_count').notNull().default(0),
      // The invitation email per role, rendered and sealed by the notifications module when the send was confirmed: the
      // worker renders no email. Cleared once the last row is handled.
      emails: jsonb().$type<PreparedEmails>(),
      // How many more places were asked for; set once, with the support request.
      askedPlaces: integer('asked_places'),
    },
    (t) => [
      check('team_import_file_name_check', sql`char_length(${t.fileName}) <= 200`),
      tenantPolicy('team_import_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// One person of the list, as the file says it: what is wrong with a row is worked out when it is read (checkRows).
export const teamImportRow = workspaces
  .table(
    'team_import_row',
    {
      // Also the request key of the invitation it becomes, so a row is never invited twice.
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id')
        .notNull()
        .references(() => teamImport.workspaceId, { onDelete: 'cascade' }),
      position: integer().notNull(),
      name: text().notNull(),
      email: text().notNull(),
      role: text().notNull(),
      groupName: text('group_name').notNull(),
      sending: boolean().notNull().default(false),
      /** Why the last send left this person out; null until one did, and once the row is corrected or sent again. */
      notSent: text('not_sent', { enum: NOT_SENT_REASONS }),
    },
    (t) => [
      check(
        'team_import_row_length_check',
        sql`char_length(${t.name}) <= 200 and char_length(${t.email}) <= 320 and char_length(${t.role}) <= 100 and char_length(${t.groupName}) <= 100`,
      ),
      // Must list exactly NOT_SENT_REASONS (domain/teamImport.ts); changing them needs a new migration.
      check('team_import_row_not_sent_check', sql`${t.notSent} in ('check', 'places', 'sender', 'paused', 'failed')`),
      index('team_import_row_order_idx').on(t.workspaceId, t.position),
      tenantPolicy('team_import_row_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

/**
 * The worker's messages for a suspended workspace (AIV-P2-037), kept until reactivation: here and not on the queue,
 * which drops a message after 14 days. Opaque ids only, as every envelope.
 */
export const heldMessage = workspaces
  .table(
    'held_message',
    {
      queue: text().notNull(),
      messageId: uuid('message_id').notNull(),
      workspaceId: uuid('workspace_id').notNull(),
      envelope: jsonb().notNull(),
      heldAt: timestamp('held_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.queue, t.messageId] }),
      index('held_message_workspace_idx').on(t.workspaceId, t.messageId),
      tenantPolicy('held_message_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// The module's events (TeamInvitationRequested.v1) and its handled messages (packages/db outboxTable, inboxTable).
export const outbox = outboxTable(workspaces);
export const inbox = inboxTable(workspaces);
