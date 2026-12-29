import { inboxTable, outboxTable } from '@credalent/db/outbox';
import { tenantPolicy } from '@credalent/db/tenant-policy';
import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgSchema,
  text,
  timestamp,
  unique,
  primaryKey,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { JobFacts } from '../domain/job-facts.ts';
import {
  COMPETENCY_ORIGINS,
  COMPETENCY_TYPES,
  CONTRACTS,
  DEADLINE_KINDS,
  JOB_STAGES,
  RUBRIC_STATUSES,
  WORK_PATTERNS,
  type PublicListing,
} from '../domain/job.ts';
import { CATALOGUE_STATUSES, ENTRY_STATES, type CodeAnchors, type Labels } from '../domain/catalogue.ts';
import { EVAL_RUN_STATUSES } from '../domain/catalogue-eval.ts';
import { APPEAL_OUTCOMES, APPEALABLE_DECISIONS, MODERATION_DECISIONS } from '../domain/moderation.ts';
import { LINK_ROLES, SKILL_CATEGORIES } from '../domain/skills.ts';
import { REQUIREMENT_SOURCES, type SkillSnapshot } from '../domain/rubric-skills.ts';
import { PROPOSAL_SOURCES, PROPOSAL_STATUSES } from '../domain/skill-proposals.ts';
import { DEFINITION_KINDS, DEFINITION_MODES, type TemplateCompetency, type TemplateSkill } from '../domain/library.ts';

export const jobs = pgSchema('jobs');

/**
 * Job scope (ADR-005 point 6, ADR-029 point 11): the owner, admins and a recruiter in no group run with
 * `app.job_scope = 'all'`; hiring owners, interviewers and a recruiter in a group see a job only when it, or its
 * client, is in their reach, and never one in `app.job_hidden_ids` ("Not on it", which wins over a client match).
 * Unset settings read as null, so no rows; an unset hidden list hides nothing, so a request that never sets it reads
 * as before. The repository filters by the same expression, so it is both layers.
 */
export const jobInScope = (id: AnyPgColumn, clientId: AnyPgColumn): SQL =>
  sql`(nullif(current_setting('app.job_scope', true), '') = 'all' or ((${id} = any(nullif(current_setting('app.job_ids', true), '')::uuid[]) or ${clientId} = any(nullif(current_setting('app.client_ids', true), '')::uuid[])) and not ${id} = any(coalesce(nullif(current_setting('app.job_hidden_ids', true), '')::uuid[], '{}'))))`;

/**
 * A catalogue key (ADR-013 point 5): lower snake case, never one of the reserved answers. Validated by format, not by a
 * list, so a published job type or pack needs no migration; the application checks it against the catalogue.
 */
const isKey = (column: AnyPgColumn): SQL =>
  sql`${column} ~ '^[a-z][a-z0-9_]{2,47}$' and ${column} not in ('none', 'several', 'other')`;

/** A restrictive policy, so it narrows the tenant policy instead of widening it. */
const restrictive = (name: string, matches: SQL) =>
  pgPolicy(name, { as: 'restrictive', for: 'all', using: matches, withCheck: matches });

export const job = jobs
  .table(
    'job',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      title: text().notNull(),
      jobType: text('job_type').notNull(),
      description: text().notNull(),
      team: text(),
      // Opaque id of a workspaces.client (ADR-004 6: no foreign key across modules); null is the team's own job.
      clientId: uuid('client_id'),
      location: text(),
      // Opaque user id of a workspaces member.
      hiringOwnerUserId: uuid('hiring_owner_user_id'),
      stage: text({ enum: JOB_STAGES }).notNull(),
      // The stage a closed job returns to when reopened (AIV-P1-206); null unless closed.
      stageBeforeClose: text('stage_before_close', { enum: JOB_STAGES }),
      published: boolean().notNull(),
      // How the candidate site names the employer; never the client's name (AIV-P1-015).
      publicDescriptor: text('public_descriptor'),
      publishedAt: timestamp('published_at', { withTimezone: true }),
      // Stated on publishing, for candidates (AIV-P1-374); null when not stated.
      contract: text({ enum: CONTRACTS }),
      workPattern: text('work_pattern', { enum: WORK_PATTERNS }),
      payMinMinor: integer('pay_min_minor'),
      payMaxMinor: integer('pay_max_minor'),
      payCurrency: text('pay_currency'),
      // No default: every insert states it (AGENTS.md 1.1).
      synthetic: boolean().notNull(),
      createdBy: uuid('created_by').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      // When the stage last changed (AIV-P2-018); jobs made before it count from migration 0026, which backfilled it.
      stageChangedAt: timestamp('stage_changed_at', { withTimezone: true }).notNull().defaultNow(),
      // When it was closed (AIV-P2-016), cleared on reopening; null for a job closed before this column existed.
      // shortcut: closed_at is not backfilled (no close time was recorded), so jobs closed before 0025 never count towards
      // a monthly target; backfill from the audit log through a contract if a pilot workspace needs its earlier closes.
      closedAt: timestamp('closed_at', { withTimezone: true }),
      // The job's next deadline (AIV-P2-018): a calendar day in the workspace's time zone and what is due on it.
      nextDeadlineOn: date('next_deadline_on', { mode: 'string' }),
      nextDeadlineKind: text('next_deadline_kind', { enum: DEADLINE_KINDS }),
      // When public applications open and close (AIV-P3-017): calendar days in APPLICATIONS_TIME_ZONE; null is no limit.
      applicationsOpenOn: date('applications_open_on', { mode: 'string' }),
      applicationsCloseOn: date('applications_close_on', { mode: 'string' }),
      // The Add a job page's id for its save (AIV-P1-481): a second save with it returns this job. Null for other jobs.
      createRequestId: uuid('create_request_id'),
      // The seniority it is for (AIV-P1-556): a track and one of its levels, or neither ("not set", jobs before it).
      seniorityTrack: text('seniority_track'),
      seniorityLevel: text('seniority_level'),
      // The workspace library revision the job was created under (AIV-P1-559); null when the workspace had no library.
      libraryRevision: integer('library_revision'),
      // The job's public address, allocated when it is created (AIV-P1-668); null for jobs made before it, until the backfill.
      publicSlug: text('public_slug'),
      // A recruiter hid the job from the candidate site (AIV-P1-668); its link still takes applications.
      hiddenFromCandidates: boolean('hidden_from_candidates').notNull().default(false),
      // A recruiter marked this job as needing the reading of the candidate's own code (AIV-P1-194, owner 6 Dec 2026).
      codeReading: boolean('code_reading').notNull().default(false),
      // The recruiter's own notes on the job (AIV-P1-670): call notes, a transcript or client emails. Never on the
      // candidate site, never read by ranking; null when there are none.
      notes: text(),
      // What the description states beyond these columns (AIV-P1-687), checked by jobFactsSchema before every write.
      facts: jsonb().$type<JobFacts>(),
    },
    (t) => [
      unique('job_workspace_id_key').on(t.workspaceId, t.id),
      unique('job_public_slug_key').on(t.publicSlug),
      uniqueIndex('job_create_request_idx').on(t.workspaceId, t.createRequestId),
      index('job_workspace_created_idx').on(t.workspaceId, t.createdAt, t.id),
      check('job_title_check', sql`btrim(${t.title}) <> ''`),
      check('job_type_key_check', isKey(t.jobType)),
      // Must list exactly SENIORITY_LEVELS (domain/seniority.ts); changing it needs a new migration.
      check(
        'job_seniority_check',
        // coalesce: half a pair makes the test NULL, which a check constraint would pass.
        sql`coalesce((${t.seniorityTrack} is null and ${t.seniorityLevel} is null) or (${t.seniorityTrack} = 'individual' and ${t.seniorityLevel} in ('entry', 'junior', 'mid', 'senior', 'staff', 'principal')) or (${t.seniorityTrack} = 'management' and ${t.seniorityLevel} in ('lead', 'manager', 'senior_manager', 'director')), false)`,
      ),
      // The stage check must list exactly JOB_STAGES; changing it needs a new migration.
      check(
        'job_stage_check',
        sql`${t.stage} in ('defining_rubric', 'collecting_evidence', 'round_1', 'decision', 'closed')`,
      ),
      check(
        'job_stage_before_close_check',
        sql`${t.stageBeforeClose} is null or (${t.stage} = 'closed' and ${t.stageBeforeClose} in ('defining_rubric', 'collecting_evidence', 'round_1', 'decision'))`,
      ),
      // Must list exactly CONTRACTS and WORK_PATTERNS.
      check('job_contract_check', sql`${t.contract} in ('permanent', 'fixed_term', 'freelance')`),
      check('job_work_pattern_check', sql`${t.workPattern} in ('on_site', 'hybrid', 'remote')`),
      check(
        'job_pay_band_check',
        sql`(${t.payMinMinor} is null and ${t.payMaxMinor} is null and ${t.payCurrency} is null) or (0 <= ${t.payMinMinor} and ${t.payMinMinor} <= ${t.payMaxMinor} and ${t.payCurrency} ~ '^[A-Z]{3}$')`,
      ),
      // A published job always has its descriptor and publish time; unpublishing keeps both. 80: PUBLIC_DESCRIPTOR_MAX.
      check(
        'job_publication_check',
        sql`not ${t.published} or (coalesce(btrim(${t.publicDescriptor}), '') <> '' and char_length(${t.publicDescriptor}) <= 80 and ${t.publishedAt} is not null)`,
      ),
      // Must list exactly DEADLINE_KINDS; a day and its kind are set and cleared together.
      check(
        'job_next_deadline_check',
        sql`(${t.nextDeadlineOn} is null and ${t.nextDeadlineKind} is null) or (${t.nextDeadlineOn} is not null and ${t.nextDeadlineKind} is not null and ${t.nextDeadlineKind} in ('shortlist', 'decision'))`,
      ),
      // validApplicationDays repeats it.
      check(
        'job_application_days_check',
        sql`${t.applicationsCloseOn} is null or ${t.applicationsOpenOn} is null or ${t.applicationsOpenOn} <= ${t.applicationsCloseOn}`,
      ),
      tenantPolicy('job_tenant_isolation', t.workspaceId),
      restrictive('job_scope', jobInScope(t.id, t.clientId)),
    ],
  )
  .enableRLS();

export const rubricVersion = jobs
  .table(
    'rubric_version',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      jobId: uuid('job_id').notNull(),
      version: integer().notNull(),
      status: text({ enum: RUBRIC_STATUSES }).notNull(),
      successStatement: text('success_statement').notNull(),
      changeNote: text('change_note'),
      createdBy: uuid('created_by').notNull(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      approvedBy: uuid('approved_by'),
      approvedAt: timestamp('approved_at', { withTimezone: true }),
      // Who last sent it for approval, and the hiring owner's note when they returned it (AIV-P1-014).
      submittedBy: uuid('submitted_by'),
      returnNote: text('return_note'),
      // Bumped on every save of a version not yet approved, so a save of an older copy is refused (AIV-P1-013).
      revision: integer().notNull().default(0),
      // When it was last sent for approval (AIV-P2-017, the desk's waiting time); null before, or never sent.
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      // The published catalogue version it was seeded from (AIV-P1-190), for its code anchors; null before then.
      catalogueVersion: integer('catalogue_version'),
      // The workspace library revision its skill snapshot was taken at (AIV-P1-560), set on approval; null before.
      libraryRevision: integer('library_revision'),
    },
    (t) => [
      // Includes the workspace, so a version cannot hang off another workspace's job (key checks skip RLS).
      foreignKey({
        name: 'rubric_version_job_fk',
        columns: [t.workspaceId, t.jobId],
        foreignColumns: [job.workspaceId, job.id],
      }),
      unique('rubric_version_workspace_id_key').on(t.workspaceId, t.id),
      unique('rubric_version_job_version_key').on(t.workspaceId, t.jobId, t.version),
      // At most one approved version per job; approving supersedes the previous one first.
      uniqueIndex('rubric_version_one_approved_idx')
        .on(t.workspaceId, t.jobId)
        .where(sql`${t.status} = 'approved'`),
      // At most one open version per job: editing resumes it instead of starting another (AIV-P1-013).
      uniqueIndex('rubric_version_one_open_idx')
        .on(t.workspaceId, t.jobId)
        .where(sql`${t.status} in ('draft', 'awaiting_approval', 'returned')`),
      check('rubric_version_version_check', sql`${t.version} >= 1`),
      check(
        'rubric_version_status_check',
        sql`${t.status} in ('draft', 'awaiting_approval', 'approved', 'superseded', 'returned')`,
      ),
      check(
        'rubric_version_approval_check',
        sql`(${t.status} in ('approved', 'superseded')) = (${t.approvedBy} is not null and ${t.approvedAt} is not null)`,
      ),
      // RETURN_NOTE_MAX in domain/job.ts.
      check('rubric_version_return_note_check', sql`char_length(${t.returnNote}) between 1 and 1000`),
      tenantPolicy('rubric_version_tenant_isolation', t.workspaceId),
      // Visible only through a job the transaction may see, so job scope reaches the rubric too.
      restrictive('rubric_version_job_scope', sql`exists (select 1 from ${job} where ${job.id} = ${t.jobId})`),
    ],
  )
  .enableRLS();

export const competency = jobs
  .table(
    'competency',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      rubricVersionId: uuid('rubric_version_id').notNull(),
      name: text().notNull(),
      evidenceExpected: text('evidence_expected').notNull(),
      // The same expectation in the candidate's second person (AIV-P1-374); null shows the candidate site's fallback.
      candidateEvidence: text('candidate_evidence'),
      weightPercent: integer('weight_percent').notNull(),
      levelNeeded: integer('level_needed').notNull(),
      type: text({ enum: COMPETENCY_TYPES }).notNull(),
      origin: text({ enum: COMPETENCY_ORIGINS }).notNull(),
      packKey: text('pack_key'),
      packVersion: integer('pack_version'),
      position: integer().notNull(),
    },
    (t) => [
      foreignKey({
        name: 'competency_rubric_version_fk',
        columns: [t.workspaceId, t.rubricVersionId],
        foreignColumns: [rubricVersion.workspaceId, rubricVersion.id],
      }),
      unique('competency_version_position_key').on(t.workspaceId, t.rubricVersionId, t.position),
      check('competency_weight_check', sql`${t.weightPercent} between 1 and 100`),
      check('competency_level_check', sql`${t.levelNeeded} between 1 and 5`),
      check('competency_type_check', sql`${t.type} in ('mandatory', 'desirable')`),
      check(
        'competency_origin_check',
        sql`${t.origin} in ('from_description', 'suggested_by_aivera', 'added_by_recruiter', 'domain_pack')`,
      ),
      check(
        'competency_domain_pack_check',
        sql`(${t.origin} = 'domain_pack') = (${t.packKey} is not null and ${t.packVersion} is not null)`,
      ),
      check('competency_pack_format_check', sql`${isKey(t.packKey)} and ${t.packVersion} >= 1`),
      tenantPolicy('competency_tenant_isolation', t.workspaceId),
      restrictive(
        'competency_job_scope',
        sql`exists (select 1 from ${rubricVersion} where ${rubricVersion.id} = ${t.rubricVersionId})`,
      ),
    ],
  )
  .enableRLS();

/**
 * A skill a rubric version requires (AIV-P1-560): the skill by key and where it comes from, the competencies of the
 * version it sits under (by name, as rubrics name them), the level needed, mandatory or desirable and an optional weight on
 * the skills' own scale. `snapshot` is the skill as approved (name, category, required-level text), written once, when the
 * version is approved; an approved version's rows are frozen like its competencies (0042).
 */
export const rubricSkill = jobs
  .table(
    'rubric_skill',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      rubricVersionId: uuid('rubric_version_id').notNull(),
      position: integer().notNull(),
      skillKey: text('skill_key').notNull(),
      source: text({ enum: REQUIREMENT_SOURCES }).notNull(),
      competencies: text().array().notNull(),
      levelNeeded: integer('level_needed').notNull(),
      type: text({ enum: COMPETENCY_TYPES }).notNull(),
      weightPercent: integer('weight_percent'),
      snapshot: jsonb().$type<SkillSnapshot>(),
    },
    (t) => [
      foreignKey({
        name: 'rubric_skill_rubric_version_fk',
        columns: [t.workspaceId, t.rubricVersionId],
        foreignColumns: [rubricVersion.workspaceId, rubricVersion.id],
      }),
      unique('rubric_skill_version_position_key').on(t.workspaceId, t.rubricVersionId, t.position),
      unique('rubric_skill_version_skill_key').on(t.workspaceId, t.rubricVersionId, t.skillKey),
      check('rubric_skill_source_check', sql`${t.source} in ('platform', 'workspace')`),
      check('rubric_skill_level_check', sql`${t.levelNeeded} between 1 and 5`),
      check('rubric_skill_type_check', sql`${t.type} in ('mandatory', 'desirable')`),
      check('rubric_skill_weight_check', sql`${t.weightPercent} between 1 and 100`),
      check('rubric_skill_competencies_check', sql`cardinality(${t.competencies}) >= 1`),
      tenantPolicy('rubric_skill_tenant_isolation', t.workspaceId),
      restrictive(
        'rubric_skill_job_scope',
        sql`exists (select 1 from ${rubricVersion} where ${rubricVersion.id} = ${t.rubricVersionId})`,
      ),
    ],
  )
  .enableRLS();

/**
 * The PDF or Word file a job was read from (AIV-P1-670): one per job, written in the transaction that creates the job. The
 * file itself is the files module's, by opaque id (ADR-004 6: no foreign key across modules). Deleting the job deletes the row;
 * its blob is removed by the same use case (there is none yet: no job is ever deleted).
 */
export const jobSourceFile = jobs
  .table(
    'job_source_file',
    {
      jobId: uuid('job_id').notNull(),
      workspaceId: uuid('workspace_id').notNull(),
      fileId: uuid('file_id').notNull(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      primaryKey({ name: 'job_source_file_pkey', columns: [t.workspaceId, t.jobId] }),
      unique('job_source_file_file_key').on(t.workspaceId, t.fileId),
      foreignKey({
        name: 'job_source_file_job_fk',
        columns: [t.workspaceId, t.jobId],
        foreignColumns: [job.workspaceId, job.id],
      }).onDelete('cascade'),
      tenantPolicy('job_source_file_tenant_isolation', t.workspaceId),
      restrictive('job_source_file_job_scope', sql`exists (select 1 from ${job} where ${job.id} = ${t.jobId})`),
    ],
  )
  .enableRLS();

/**
 * The candidate site's read model (AIV-P3-002): one row per job ever published, written in the publishing
 * transaction. Public reads run as aivera_public, which may select only the public columns (grants.sql) and, through
 * `public_job_public_read`, every row; `workspace_id` is the one private column it may also read (AIV-P3-008: the apply form's slug lookup, closed and paused rows included; ids are opaque), `job_id` stays for the writers. `open` is false once
 * unpublished, so an old link can say "no longer open". `paused` hides every listing of a suspended workspace.
 */
export const publicJob = jobs
  .table(
    'public_job',
    {
      jobId: uuid('job_id').primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      slug: text().notNull(),
      title: text().notNull(),
      jobType: text('job_type').notNull(),
      descriptor: text().notNull(),
      location: text(),
      payMinMinor: integer('pay_min_minor'),
      payMaxMinor: integer('pay_max_minor'),
      payCurrency: text('pay_currency'),
      // "About the job" (AIV-P1-374): checked by the job table's own constraints when written.
      description: text(),
      contract: text({ enum: CONTRACTS }),
      workPattern: text('work_pattern', { enum: WORK_PATTERNS }),
      // Rows written before AIV-P1-374 hold the recruiter's `evidenceExpected`; reads keep only candidate fields.
      competencies: jsonb().$type<PublicListing['competencies']>().notNull(),
      postedAt: timestamp('posted_at', { withTimezone: true }).notNull(),
      open: boolean().notNull(),
      // The workspace is suspended (AIV-P2-037): hidden from the candidate site until it is reactivated, `open` kept.
      paused: boolean().notNull().default(false),
      // False while a recruiter hides the job (AIV-P1-668): off /jobs, the list API and the sitemap, `open` kept, so its
      // link still takes applications until the close day.
      listed: boolean().notNull().default(true),
      // The job's application days (AIV-P3-017), copied on every listing write; `applicationsState` decides from them.
      applicationsOpenOn: date('applications_open_on', { mode: 'string' }),
      applicationsCloseOn: date('applications_close_on', { mode: 'string' }),
      // An operator's moderation decision (#530) on the listing as it reads now; every listing write clears it, so a
      // changed listing is checked again. Null: no person has decided.
      moderation: text({ enum: MODERATION_DECISIONS }),
      // When the oldest open appeal of a decision on this listing was sent (AIV-P5-062), for the operator bell's one
      // query over every workspace; null when none waits. The appeal itself is in `listing_decision`.
      appealedAt: timestamp('appealed_at', { withTimezone: true }),
    },
    (t) => [
      // Must list exactly MODERATION_DECISIONS.
      check('public_job_moderation_check', sql`${t.moderation} in ('no_problem', 'fix_asked', 'removed')`),
      foreignKey({
        name: 'public_job_job_fk',
        columns: [t.workspaceId, t.jobId],
        foreignColumns: [job.workspaceId, job.id],
      }).onDelete('cascade'),
      unique('public_job_slug_key').on(t.slug),
      index('public_job_open_posted_idx').on(t.open, t.postedAt),
      tenantPolicy('public_job_tenant_isolation', t.workspaceId),
      // The one non-tenant policy in the schema: reads only, and only as the public role (tenancy.test.ts allows
      // exactly this one). Matching on current_user, not `TO aivera_public`, so the migration needs no such role.
      pgPolicy('public_job_public_read', {
        as: 'permissive',
        for: 'select',
        using: sql`current_user = 'aivera_public'`,
      }),
    ],
  )
  .enableRLS();

/**
 * An operator's "Ask for a fix" or "Remove" on a listing, and its owner's one appeal of it (AIV-P5-062). The appeal and
 * its outcome are columns of the decision, so a decision cannot have two.
 */
export const listingDecision = jobs
  .table(
    'listing_decision',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      jobId: uuid('job_id').notNull(),
      decision: text({ enum: APPEALABLE_DECISIONS }).notNull(),
      // Shown to the owner, as in the decision email.
      reason: text().notNull(),
      decidedBy: uuid('decided_by').notNull(),
      decidedAt: timestamp('decided_at', { withTimezone: true }).notNull(),
      // The recruiter's latest choice, before the removal or since (`setHidden`): hidden, so an accepted appeal puts the
      // job back hidden, never shown.
      hiddenBefore: boolean('hidden_before').notNull(),
      appealedBy: uuid('appealed_by'),
      appealedAt: timestamp('appealed_at', { withTimezone: true }),
      explanation: text(),
      outcome: text({ enum: APPEAL_OUTCOMES }),
      outcomeReason: text('outcome_reason'),
      outcomeBy: uuid('outcome_by'),
      outcomeAt: timestamp('outcome_at', { withTimezone: true }),
    },
    (t) => [
      // Must list exactly APPEALABLE_DECISIONS and APPEAL_OUTCOMES.
      check('listing_decision_check', sql`${t.decision} in ('fix_asked', 'removed')`),
      check('listing_decision_outcome_check', sql`${t.outcome} in ('accepted', 'kept')`),
      check(
        'listing_decision_appeal_check',
        sql`num_nulls(${t.appealedBy}, ${t.appealedAt}, ${t.explanation}) in (0, 3)`,
      ),
      check(
        'listing_decision_outcome_whole_check',
        sql`num_nulls(${t.outcome}, ${t.outcomeReason}, ${t.outcomeBy}, ${t.outcomeAt}) in (0, 4) and (${t.outcome} is null or ${t.appealedAt} is not null)`,
      ),
      foreignKey({
        name: 'listing_decision_job_fk',
        columns: [t.workspaceId, t.jobId],
        foreignColumns: [job.workspaceId, job.id],
      }).onDelete('cascade'),
      index('listing_decision_job_idx').on(t.workspaceId, t.jobId, t.decidedAt),
      tenantPolicy('listing_decision_tenant_isolation', t.workspaceId),
      restrictive('listing_decision_job_scope', sql`exists (select 1 from ${job} where ${job.id} = ${t.jobId})`),
    ],
  )
  .enableRLS();

// Events written in the same transaction as the change; the relay sends them to Service Bus (AIV-P0-014).
export const outbox = outboxTable(jobs);

/*
 * The catalogue (ADR-013): platform tables with no workspace_id and no tenant policy, since they hold no workspace,
 * candidate or personal data (tenancy.test.ts lists each). A published version never changes: the triggers of
 * migration 0016 refuse UPDATE, DELETE and TRUNCATE of its rows for every role. References between catalogue tables
 * are foreign keys, since this module owns them all.
 */

/** An operator's opaque identity user id, or the system actor that seeded version 1. Never a name or an email. */
const isActor = (column: AnyPgColumn): SQL =>
  sql`(${column} = 'system:seed' or ${column} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')`;
const hasEnglish = (column: AnyPgColumn): SQL =>
  // coalesce: a missing `en` makes the test NULL, which a check constraint would pass.
  sql`coalesce(jsonb_typeof(${column}->'en') = 'string' and btrim(${column}->>'en') <> '', false)`;
const filled = (column: AnyPgColumn): SQL => sql`btrim(${column}) <> ''`;
const stateCheck = (column: AnyPgColumn): SQL => sql`${column} in ('draft', 'published', 'deprecated', 'archived')`;

export const catalogueVersion = jobs.table(
  'catalogue_version',
  {
    version: integer().primaryKey(),
    status: text({ enum: CATALOGUE_STATUSES }).notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    publishedBy: text('published_by'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    reason: text(),
    // A draft's edit count and its last editor: each save names the revision it read, so a stale one is refused
    // (ADR-013 point 3).
    revision: integer().notNull().default(0),
    revisedBy: text('revised_by'),
    // When the draft was last saved (AIV-P2-051, the console home); null until its first save after this column.
    revisedAt: timestamp('revised_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('catalogue_version_one_draft_idx')
      .on(t.status)
      .where(sql`${t.status} = 'draft'`),
    check('catalogue_version_version_check', sql`${t.version} >= 1`),
    check('catalogue_version_status_check', sql`${t.status} in ('draft', 'published')`),
    check(
      'catalogue_version_published_check',
      sql`(${t.status} = 'published') = (${t.publishedBy} is not null and ${t.publishedAt} is not null and ${t.reason} is not null)`,
    ),
    check('catalogue_version_reason_check', sql`char_length(btrim(${t.reason})) >= 10`),
    check(
      'catalogue_version_actor_check',
      sql`${isActor(t.createdBy)} and (${t.publishedBy} is null or ${isActor(t.publishedBy)})`,
    ),
    check('catalogue_version_revised_by_check', sql`${t.revisedBy} is null or ${isActor(t.revisedBy)}`),
  ],
);

const version = () =>
  integer()
    .notNull()
    .references(() => catalogueVersion.version);

/** A job family (AIV-P1-556): the job types are its roles. */
export const catalogueFamily = jobs.table(
  'catalogue_family',
  {
    version: version(),
    key: text().notNull(),
    position: integer().notNull(),
    label: jsonb().$type<Labels>().notNull(),
    state: text({ enum: ENTRY_STATES }).notNull().default('published'),
  },
  (t) => [
    primaryKey({ name: 'catalogue_family_pkey', columns: [t.version, t.key] }),
    check('catalogue_family_key_check', isKey(t.key)),
    check('catalogue_family_label_check', hasEnglish(t.label)),
    check('catalogue_family_state_check', stateCheck(t.state)),
  ],
);

export const catalogueJobType = jobs.table(
  'catalogue_job_type',
  {
    version: version(),
    key: text().notNull(),
    position: integer().notNull(),
    label: jsonb().$type<Labels>().notNull(),
    evidence: jsonb().$type<Labels>().notNull(),
    starterCompetencies: text('starter_competencies').array().notNull(),
    // Code anchors per starter competency name (AIV-P1-190); validated at publish (validCodeAnchors).
    codeAnchors: jsonb('code_anchors').$type<Record<string, CodeAnchors>>().notNull().default({}),
    state: text({ enum: ENTRY_STATES }).notNull().default('published'),
    // Its family (AIV-P1-556); null until an operator places a job type added before families existed.
    family: text(),
  },
  (t) => [
    primaryKey({ name: 'catalogue_job_type_pkey', columns: [t.version, t.key] }),
    foreignKey({
      name: 'catalogue_job_type_family_fk',
      columns: [t.version, t.family],
      foreignColumns: [catalogueFamily.version, catalogueFamily.key],
    }),
    check('catalogue_job_type_key_check', isKey(t.key)),
    check('catalogue_job_type_label_check', sql`${hasEnglish(t.label)} and ${hasEnglish(t.evidence)}`),
    // The names of its default competencies (catalogue_job_type_competency), kept beside them for every reader.
    check('catalogue_job_type_starters_check', sql`cardinality(${t.starterCompetencies}) between 1 and 10`),
    check('catalogue_job_type_state_check', stateCheck(t.state)),
  ],
);

export const catalogueRegion = jobs.table(
  'catalogue_region',
  {
    version: version(),
    key: text().notNull(),
    position: integer().notNull(),
    label: jsonb().$type<Labels>().notNull(),
    state: text({ enum: ENTRY_STATES }).notNull().default('published'),
  },
  (t) => [
    primaryKey({ name: 'catalogue_region_pkey', columns: [t.version, t.key] }),
    // Two letters allowed ("eu", "uk"): a market's usual short name (AIV-P2-059).
    check(
      'catalogue_region_key_check',
      sql`${t.key} ~ '^[a-z][a-z0-9_]{1,47}$' and ${t.key} not in ('none', 'several', 'other')`,
    ),
    check('catalogue_region_label_check', hasEnglish(t.label)),
    check('catalogue_region_state_check', stateCheck(t.state)),
  ],
);

export const cataloguePack = jobs.table(
  'catalogue_pack',
  {
    version: version(),
    key: text().notNull(),
    position: integer().notNull(),
    label: jsonb().$type<Labels>().notNull(),
    state: text({ enum: ENTRY_STATES }).notNull().default('published'),
  },
  (t) => [
    primaryKey({ name: 'catalogue_pack_pkey', columns: [t.version, t.key] }),
    check('catalogue_pack_key_check', isKey(t.key)),
    check('catalogue_pack_label_check', hasEnglish(t.label)),
    check('catalogue_pack_state_check', stateCheck(t.state)),
  ],
);

/** What a pack competency and a regional hint share: a skill shown with evidence, never mandatory (ADR-013 point 11). */
const skill = () => ({
  version: version(),
  packKey: text('pack_key').notNull(),
  position: integer().notNull(),
  name: text().notNull(),
  meaning: text().notNull(),
  evidence: text().notNull(),
  level1: text('level_1').notNull(),
  // Null in versions published before AIV-P1-557 (immutable); every later save gives all five levels.
  level2: text('level_2'),
  level3: text('level_3').notNull(),
  level4: text('level_4'),
  level5: text('level_5').notNull(),
  // Reviewer guidance (AIV-P1-557): what you see at a level, and what suggests it is overstated. Never scored.
  indicators: text()
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  negativeIndicators: text('negative_indicators')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  // Job type keys: no foreign key reaches array elements, so the editor validates them (AIV-P2-045).
  appliesTo: text('applies_to').array().notNull(),
  levelNeeded: integer('level_needed').notNull(),
  type: text({ enum: ['desirable'] }).notNull(),
  state: text({ enum: ENTRY_STATES }).notNull().default('published'),
});

type SkillColumns = Record<'name' | 'meaning' | 'evidence' | 'levelNeeded' | 'type' | 'state', AnyPgColumn>;
const skillChecks = (table: string, t: SkillColumns) => [
  check(`${table}_text_check`, sql`${filled(t.name)} and ${filled(t.meaning)} and ${filled(t.evidence)}`),
  check(`${table}_level_check`, sql`${t.levelNeeded} in (2, 3)`),
  check(`${table}_type_check`, sql`${t.type} = 'desirable'`),
  check(`${table}_state_check`, stateCheck(t.state)),
];

// At most 4 core competencies per job type per pack spans rows: the editor checks it (AIV-P2-045), a test checks v1.
export const cataloguePackCompetency = jobs.table(
  'catalogue_pack_competency',
  { ...skill(), core: text().array().notNull() },
  (t) => [
    primaryKey({ name: 'catalogue_pack_competency_pkey', columns: [t.version, t.packKey, t.position] }),
    foreignKey({
      name: 'catalogue_pack_competency_pack_fk',
      columns: [t.version, t.packKey],
      foreignColumns: [cataloguePack.version, cataloguePack.key],
    }),
    ...skillChecks('catalogue_pack_competency', t),
    check('catalogue_pack_competency_core_check', sql`${t.core} <@ ${t.appliesTo}`),
  ],
);

export const catalogueRegionalHint = jobs.table(
  'catalogue_regional_hint',
  { ...skill(), region: text().notNull() },
  (t) => [
    primaryKey({ name: 'catalogue_regional_hint_pkey', columns: [t.version, t.packKey, t.region, t.position] }),
    foreignKey({
      name: 'catalogue_regional_hint_pack_fk',
      columns: [t.version, t.packKey],
      foreignColumns: [cataloguePack.version, cataloguePack.key],
    }),
    foreignKey({
      name: 'catalogue_regional_hint_region_fk',
      columns: [t.version, t.region],
      foreignColumns: [catalogueRegion.version, catalogueRegion.key],
    }),
    ...skillChecks('catalogue_regional_hint', t),
  ],
);

/**
 * A skill (AIV-P1-558, ADR-013 amendment): versioned like a pack, so a published version's skills never change. New in
 * 0039. Five level descriptions on the proficiency framework (AIV-P1-557).
 */
export const catalogueSkill = jobs.table(
  'catalogue_skill',
  {
    version: version(),
    key: text().notNull(),
    position: integer().notNull(),
    name: text().notNull(),
    category: text({ enum: SKILL_CATEGORIES }).notNull(),
    description: text().notNull(),
    level1: text('level_1').notNull(),
    level2: text('level_2').notNull(),
    level3: text('level_3').notNull(),
    level4: text('level_4').notNull(),
    level5: text('level_5').notNull(),
    state: text({ enum: ENTRY_STATES }).notNull().default('published'),
  },
  (t) => [
    primaryKey({ name: 'catalogue_skill_pkey', columns: [t.version, t.key] }),
    check('catalogue_skill_key_check', isKey(t.key)),
    check(
      'catalogue_skill_text_check',
      sql`${filled(t.name)} and ${filled(t.description)} and ${filled(t.level1)} and ${filled(t.level2)} and ${filled(t.level3)} and ${filled(t.level4)} and ${filled(t.level5)}`,
    ),
    check(
      'catalogue_skill_category_check',
      sql`${t.category} in ('technical', 'tool', 'framework', 'method', 'domain', 'behavioural', 'leadership')`,
    ),
    check('catalogue_skill_state_check', stateCheck(t.state)),
  ],
);

/**
 * A skill's alias, kept as written and normalised (`normaliseAlias`, domain/skills.ts). Unique per version and skill, so
 * the same normalised alias may sit on two skills: that is what "ambiguous" means. `context` is a job family key.
 */
export const catalogueSkillAlias = jobs.table(
  'catalogue_skill_alias',
  {
    version: version(),
    skillKey: text('skill_key').notNull(),
    normalised: text().notNull(),
    alias: text().notNull(),
    context: text(),
  },
  (t) => [
    primaryKey({ name: 'catalogue_skill_alias_pkey', columns: [t.version, t.skillKey, t.normalised] }),
    foreignKey({
      name: 'catalogue_skill_alias_skill_fk',
      columns: [t.version, t.skillKey],
      foreignColumns: [catalogueSkill.version, catalogueSkill.key],
    }),
    foreignKey({
      name: 'catalogue_skill_alias_context_fk',
      columns: [t.version, t.context],
      foreignColumns: [catalogueFamily.version, catalogueFamily.key],
    }),
    index('catalogue_skill_alias_lookup_idx').on(t.version, t.normalised),
    check('catalogue_skill_alias_text_check', sql`${filled(t.alias)} and ${filled(t.normalised)}`),
  ],
);

/**
 * A skill's link to a competency of the same version (many to many): `pack_key` is '' for a job type's starter
 * competency, and `competency_key` is the competency's name without case or extra spaces. A skill cannot link twice to
 * one competency (the primary key). See `SkillLink` for the rule when a skill sits under several.
 */
export const catalogueSkillLink = jobs.table(
  'catalogue_skill_link',
  {
    version: version(),
    skillKey: text('skill_key').notNull(),
    packKey: text('pack_key').notNull().default(''),
    competencyKey: text('competency_key').notNull(),
    competency: text().notNull(),
    importance: integer().notNull(),
    role: text({ enum: LINK_ROLES }).notNull(),
  },
  (t) => [
    primaryKey({
      name: 'catalogue_skill_link_pkey',
      columns: [t.version, t.skillKey, t.packKey, t.competencyKey],
    }),
    foreignKey({
      name: 'catalogue_skill_link_skill_fk',
      columns: [t.version, t.skillKey],
      foreignColumns: [catalogueSkill.version, catalogueSkill.key],
    }),
    check('catalogue_skill_link_text_check', sql`${filled(t.competency)} and ${filled(t.competencyKey)}`),
    // Must match IMPORTANCE_LEVELS (domain/skills.ts); changing it needs a new migration.
    check('catalogue_skill_link_importance_check', sql`${t.importance} between 1 and 5`),
    check('catalogue_skill_link_role_check', sql`${t.role} in ('fundamental', 'supporting')`),
  ],
);

/**
 * A platform competency (ADR-013 amendment, owner 19 Dec 2026): one reusable definition that job types take as their
 * defaults and skills link to. Industry kits keep their own competencies (`catalogue_pack_competency`).
 */
export const catalogueCompetency = jobs.table(
  'catalogue_competency',
  {
    version: version(),
    key: text().notNull(),
    position: integer().notNull(),
    name: text().notNull(),
    meaning: text().notNull(),
    evidence: text().notNull(),
    level1: text('level_1').notNull(),
    level2: text('level_2').notNull(),
    level3: text('level_3').notNull(),
    level4: text('level_4').notNull(),
    level5: text('level_5').notNull(),
    indicators: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    negativeIndicators: text('negative_indicators')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    state: text({ enum: ENTRY_STATES }).notNull().default('published'),
  },
  (t) => [
    primaryKey({ name: 'catalogue_competency_pkey', columns: [t.version, t.key] }),
    check('catalogue_competency_key_check', isKey(t.key)),
    check(
      'catalogue_competency_text_check',
      sql`${filled(t.name)} and ${filled(t.meaning)} and ${filled(t.evidence)} and ${filled(t.level1)} and ${filled(t.level2)} and ${filled(t.level3)} and ${filled(t.level4)} and ${filled(t.level5)}`,
    ),
    check('catalogue_competency_state_check', stateCheck(t.state)),
  ],
);

/**
 * A job type's default competency: what Add a job pre-fills, with its weight, level needed and type. The recruiter
 * edits every one and the hiring owner approves the rubric (AGENTS.md 1.5). Weights total 100 per job type: the save
 * checks it (one row cannot), as the rubric's own trigger does for jobs.
 */
export const catalogueJobTypeCompetency = jobs.table(
  'catalogue_job_type_competency',
  {
    version: version(),
    jobTypeKey: text('job_type_key').notNull(),
    competencyKey: text('competency_key').notNull(),
    position: integer().notNull(),
    weightPercent: integer('weight_percent').notNull(),
    levelNeeded: integer('level_needed').notNull(),
    type: text({ enum: ['mandatory', 'desirable'] }).notNull(),
  },
  (t) => [
    primaryKey({ name: 'catalogue_job_type_competency_pkey', columns: [t.version, t.jobTypeKey, t.competencyKey] }),
    foreignKey({
      name: 'catalogue_job_type_competency_job_type_fk',
      columns: [t.version, t.jobTypeKey],
      foreignColumns: [catalogueJobType.version, catalogueJobType.key],
    }),
    foreignKey({
      name: 'catalogue_job_type_competency_competency_fk',
      columns: [t.version, t.competencyKey],
      foreignColumns: [catalogueCompetency.version, catalogueCompetency.key],
    }),
    check('catalogue_job_type_competency_weight_check', sql`${t.weightPercent} between 1 and 100`),
    check('catalogue_job_type_competency_level_check', sql`${t.levelNeeded} between 1 and 5`),
    check('catalogue_job_type_competency_type_check', sql`${t.type} in ('mandatory', 'desirable')`),
  ],
);

/**
 * The skills review queue (AIV-P1-558): a skill the assistant proposed from a job description, waiting for an operator.
 * A platform table: it holds the proposed name, a bounded excerpt of the description and the nearest existing skills,
 * never a workspace, a job, a person or a candidate's text. Nothing in it is a skill until it is approved.
 */
export const skillProposal = jobs.table(
  'skill_proposal',
  {
    id: uuid().primaryKey(),
    name: text().notNull(),
    normalisedName: text('normalised_name').notNull(),
    categoryGuess: text('category_guess', { enum: SKILL_CATEGORIES }),
    source: text({ enum: PROPOSAL_SOURCES }).notNull(),
    excerpt: text(),
    nearest: jsonb().$type<{ key: string; name: string }[]>().notNull(),
    status: text({ enum: PROPOSAL_STATUSES }).notNull().default('pending'),
    proposedAt: timestamp('proposed_at', { withTimezone: true }).notNull(),
    decidedBy: text('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedReason: text('decided_reason'),
    // The skill the proposal became (approved) or joined as an alias (merged).
    decidedSkill: text('decided_skill'),
  },
  (t) => [
    // The assistant proposing the same name twice leaves one pending row.
    uniqueIndex('skill_proposal_pending_name_idx')
      .on(t.normalisedName)
      .where(sql`${t.status} = 'pending'`),
    index('skill_proposal_status_idx').on(t.status, t.proposedAt),
    check(
      'skill_proposal_text_check',
      sql`${filled(t.name)} and ${filled(t.normalisedName)} and char_length(${t.excerpt}) <= 400 and char_length(${t.name}) <= 120`,
    ),
    check('skill_proposal_source_check', sql`${t.source} = 'job_description'`),
    check('skill_proposal_status_check', sql`${t.status} in ('pending', 'approved', 'merged', 'rejected')`),
    check(
      'skill_proposal_decided_check',
      sql`(${t.status} = 'pending') = (${t.decidedBy} is null and ${t.decidedAt} is null and ${t.decidedReason} is null) and (${t.status} in ('approved', 'merged')) = (${t.decidedSkill} is not null)`,
    ),
    check(
      'skill_proposal_reason_check',
      sql`${t.decidedReason} is null or char_length(btrim(${t.decidedReason})) >= 10`,
    ),
  ],
);

/**
 * The eval runs on catalogue drafts (AIV-P2-048, ADR-013 point 12): each against the draft content it was asked for
 * (`content_hash`), with the keys it sends to the model and, once finished, the result. At most one runs per draft (the
 * partial unique index). A platform table: no workspace data, golden-case ids and rates only.
 */
export const catalogueEvalRun = jobs.table(
  'catalogue_eval_run',
  {
    id: uuid().primaryKey(),
    // Null once its draft is discarded (AIV-P2-049): the run stays, so its tokens still count against the day's budget.
    version: integer().references(() => catalogueVersion.version, { onDelete: 'set null' }),
    contentHash: text('content_hash').notNull(),
    keys: jsonb().$type<{ domains: string[]; regions: string[] }>().notNull(),
    status: text({ enum: EVAL_RUN_STATUSES }).notNull(),
    requestedBy: text('requested_by').notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    tokens: integer().notNull().default(0),
    result: jsonb(),
  },
  (t) => [
    uniqueIndex('catalogue_eval_run_one_running_idx')
      .on(t.version)
      .where(sql`${t.status} = 'running'`),
    index('catalogue_eval_run_latest_idx').on(t.version, t.requestedAt),
    check('catalogue_eval_run_status_check', sql`${t.status} in ('running', 'passed', 'failed', 'error')`),
    check('catalogue_eval_run_hash_check', sql`${t.contentHash} ~ '^[0-9a-f]{64}$'`),
    check('catalogue_eval_run_actor_check', isActor(t.requestedBy)),
    check('catalogue_eval_run_tokens_check', sql`${t.tokens} >= 0`),
    check(
      'catalogue_eval_run_finished_check',
      sql`(${t.status} = 'running') = (${t.finishedAt} is null) and (${t.status} in ('passed', 'failed')) = (${t.result} is not null)`,
    ),
  ],
);

/**
 * A workspace's library (AIV-P1-559, ADR-013 amendment): one row per workspace, made by its first save. `revision` counts
 * every save of a definition, template or the policy, and a job pins it when it is created (`job.library_revision`).
 * The evidence policy sits here: the kinds it asks for by default, and the kinds it never asks for, which always
 * include proprietary code and confidential material (AIV-P1-561).
 */
export const workspaceLibrary = jobs
  .table(
    'workspace_library',
    {
      workspaceId: uuid('workspace_id').primaryKey(),
      revision: integer().notNull(),
      askByDefault: text('ask_by_default')
        .array()
        .notNull()
        .default(sql`'{}'::text[]`),
      neverAsk: text('never_ask').array().notNull(),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
      updatedBy: uuid('updated_by').notNull(),
    },
    (t) => [
      check('workspace_library_revision_check', sql`${t.revision} >= 1`),
      // Must list exactly POLICY_KINDS (domain/library.ts); changing it needs a new migration.
      check(
        'workspace_library_ask_check',
        sql`${t.askByDefault} <@ array['cv', 'repository', 'document', 'shipped_product', 'reference_call', 'portal_submission', 'interview_note', 'assessment', 'portfolio', 'certification']`,
      ),
      check(
        'workspace_library_never_check',
        sql`${t.neverAsk} @> array['proprietary_code', 'confidential_material'] and ${t.neverAsk} <@ array['cv', 'repository', 'document', 'shipped_product', 'reference_call', 'portal_submission', 'interview_note', 'assessment', 'portfolio', 'certification', 'proprietary_code', 'confidential_material'] and not (${t.askByDefault} && ${t.neverAsk})`,
      ),
      tenantPolicy('workspace_library_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

/**
 * A workspace's own definition of a competency or a skill (AIV-P1-559). `new` is private to the workspace; `extends` and
 * `overrides` name a platform entry: a skill by its key, a competency by its pack key and the key of its name
 * (`nameKey`, as skill links do). A null field is "not set" (`resolveDefinition`). The platform tables are never written.
 */
export const libraryDefinition = jobs
  .table(
    'library_definition',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      kind: text({ enum: DEFINITION_KINDS }).notNull(),
      mode: text({ enum: DEFINITION_MODES }).notNull(),
      packKey: text('pack_key').notNull(),
      key: text().notNull(),
      name: text().notNull(),
      category: text({ enum: SKILL_CATEGORIES }),
      description: text(),
      level1: text('level_1'),
      level2: text('level_2'),
      level3: text('level_3'),
      level4: text('level_4'),
      level5: text('level_5'),
      indicators: text().array(),
      negativeIndicators: text('negative_indicators').array(),
      aliases: text().array(),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
      updatedBy: uuid('updated_by').notNull(),
    },
    (t) => [
      unique('library_definition_ref_key').on(t.workspaceId, t.kind, t.packKey, t.key),
      check('library_definition_kind_check', sql`${t.kind} in ('competency', 'skill')`),
      check('library_definition_mode_check', sql`${t.mode} in ('extends', 'overrides', 'new')`),
      check('library_definition_text_check', sql`${filled(t.key)} and ${filled(t.name)}`),
      // A private definition has its own key, all it needs and no platform entry.
      check(
        'library_definition_new_check',
        sql`${t.mode} <> 'new' or (${isKey(t.key)} and ${t.packKey} = '' and ${filled(t.description)} and ${t.level1} is not null and ${t.level2} is not null and ${t.level3} is not null and ${t.level4} is not null and ${t.level5} is not null)`,
      ),
      check(
        'library_definition_category_check',
        sql`(${t.kind} = 'skill' and ${t.mode} = 'new') = (${t.category} is not null)`,
      ),
      // Aliases are a skill's, indicators a competency's.
      check(
        'library_definition_lists_check',
        sql`(${t.kind} = 'skill' and ${t.indicators} is null and ${t.negativeIndicators} is null) or (${t.kind} = 'competency' and ${t.aliases} is null)`,
      ),
      index('library_definition_workspace_idx').on(t.workspaceId, t.kind),
      tenantPolicy('library_definition_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

/** A role template (AIV-P1-559): competencies and skills with levels and weights, and a seniority, a job starts from. */
export const roleTemplate = jobs
  .table(
    'role_template',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      name: text().notNull(),
      seniorityTrack: text('seniority_track'),
      seniorityLevel: text('seniority_level'),
      competencies: jsonb().$type<TemplateCompetency[]>().notNull(),
      skills: jsonb().$type<TemplateSkill[]>().notNull(),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
      updatedBy: uuid('updated_by').notNull(),
    },
    (t) => [
      unique('role_template_name_key').on(t.workspaceId, t.name),
      check('role_template_name_check', sql`${filled(t.name)}`),
      // As job_seniority_check; must list exactly SENIORITY_LEVELS.
      check(
        'role_template_seniority_check',
        sql`coalesce((${t.seniorityTrack} is null and ${t.seniorityLevel} is null) or (${t.seniorityTrack} = 'individual' and ${t.seniorityLevel} in ('entry', 'junior', 'mid', 'senior', 'staff', 'principal')) or (${t.seniorityTrack} = 'management' and ${t.seniorityLevel} in ('lead', 'manager', 'senior_manager', 'director')), false)`,
      ),
      check(
        'role_template_lists_check',
        sql`jsonb_typeof(${t.competencies}) = 'array' and jsonb_typeof(${t.skills}) = 'array'`,
      ),
      tenantPolicy('role_template_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// Handled worker messages (AIV-P0-015), so a redelivered catalogue eval message is skipped (AIV-P2-048).
export const inbox = inboxTable(jobs);
