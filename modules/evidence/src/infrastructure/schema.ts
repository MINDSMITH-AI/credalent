import { inboxTable, outboxTable } from '@credalent/db/outbox';
import { jobScopePolicy, parentScopePolicy, tenantPolicy } from '@credalent/db/tenant-policy';
import { sql, type SQL } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  json,
  jsonb,
  pgPolicy,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { CodeSelection } from '../domain/code-selection.ts';
import { CV_PARSE_STATUSES, NOTE_REASONS, type KeptRead } from '../domain/cv.ts';
import { DOCUMENT_READ_STATUSES } from '../domain/document.ts';
import { LINK_FAILURES, LINK_READ_STATUSES, LINK_VIAS } from '../domain/link.ts';
import { CODE_READING_STATUSES, type CodeFinding } from '../domain/codeReading.ts';
import { COMPARISON_METHODS, COMPARISON_OUTCOMES } from '../domain/corroboration.ts';
import { REFERENCE_ORIGINS, REFERENCE_LEVELS, type ReferenceClaim } from '../domain/reference.ts';
import { REFERENCE_ROLES, PROVENANCES, SOURCE_KINDS, STRENGTHS } from '../domain/evidence.ts';
import { ASKS_FOR_KEYS, REVIEW_RATINGS } from '../domain/credentials.ts';
import { DUPLICATE_RESOLUTIONS } from '../domain/fingerprint.ts';
import { GAP_KINDS, MAPPING_FAILURE_REASONS, type RunSource, type StoredChange } from '../domain/mapping.ts';
import { PROFILE_EXPANSION_STATUSES, REPOSITORY_READ_STATUSES, REPOSITORY_VIAS } from '../domain/repository.ts';
import { AI_POLICIES, QUESTION_TYPES, type FactAsk } from '../domain/questions.ts';
import {
  DEFAULT_FOLLOW_UP,
  DELIVERY_FAILURES,
  REQUEST_CHANNELS,
  REQUEST_ITEM_KINDS,
  REQUEST_STATUSES,
  type SkillAsk,
} from '../domain/request.ts';
import {
  type Citation,
  COVERAGE_GAPS,
  GRADE_REASONS,
  SIGNAL_KINDS,
  SIGNAL_WEIGHTS,
  SKILL_GRADES,
} from '../domain/skill-signals/classify.ts';

export const evidence = pgSchema('evidence');

const tz = { withTimezone: true } as const;

/**
 * The words of `value` as the top-bar search reads them (AIV-P1-794), the same for a stored text and for a query. In
 * English, because evidence is written in it; a word in another script is kept as it is. Accents and Arabic vowel marks
 * are removed and every other sign is a space, or "src/eval.py" would be one word.
 */
export const wordsOf = (value: SQL) =>
  sql`to_tsvector('english', regexp_replace(regexp_replace(${value}, '[\\u0300-\\u036F\\u064B-\\u065F\\u0670]', '', 'g'), '[^[:alnum:]]+', ' ', 'g'))`;
// shortcut: words past the first 100,000 characters are not found (past 1 MB of them PostgreSQL refuses the row); split the
// text over rows if recruiters miss the end of a very long page.
const searchWords = (column: AnyPgColumn) => wordsOf(sql`left(normalize(${column}, NFKD), 100000)`);
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

// label, url, check_method and every item's text are candidate personal data (PERSONAL_DATA_FIELDS): never log a row.
export const source = evidence
  .table(
    'source',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      // The candidates module's person id: an opaque id, no foreign key across modules (AGENTS.md 3.3).
      candidateId: uuid('candidate_id').notNull(),
      kind: text({ enum: SOURCE_KINDS }).notNull(),
      label: text().notNull(),
      url: text(),
      blobFileId: text('blob_file_id'),
      capturedAt: timestamp('captured_at', tz).notNull(),
      checkedAt: timestamp('checked_at', tz),
      checkMethod: text('check_method'),
      // No default: every insert states it (AGENTS.md 1.1).
      synthetic: boolean().notNull(),
      createdAt: timestamp('created_at', tz).notNull(),
      // The SimHash of the source's text (AIV-P1-071); null when it carried too little signal. Never the text itself.
      textFingerprint: text('text_fingerprint'),
      // The label's words, for search only: no read selects them.
      searchWords: tsvector('search_words').generatedAlwaysAs((): SQL => searchWords(source.label)),
    },
    (t) => [
      // Every row about a source names its candidate through this key, ON UPDATE CASCADE: a duplicate merge (AIV-P1-018)
      // moves a source to another candidate and its reads, items, notes and flags follow.
      unique('source_workspace_candidate_key').on(t.workspaceId, t.id, t.candidateId),
      // Must list exactly SOURCE_KINDS (domain/evidence.ts); changing it needs a new migration.
      check(
        'source_kind_check',
        sql`${t.kind} in ('cv', 'repository', 'document', 'shipped_product', 'reference_call', 'portal_submission', 'interview_note', 'assessment', 'portfolio', 'certification')`,
      ),
      check('source_url_check', sql`${t.url} is null or ${t.url} like 'https://%'`),
      check('source_text_fingerprint_check', sql`${t.textFingerprint} ~ '^[0-9a-f]{16}$'`),
      // FileClean.v1 finds the CV sources waiting for a file (AIV-P1-025).
      index('source_blob_file_idx').on(t.workspaceId, t.blobFileId),
      // Every read of a candidate's sources (AIV-P2-061).
      index('source_candidate_idx').on(t.workspaceId, t.candidateId),
      // One CV source per candidate and file, so a redelivered or repeated arrival parses it once (AIV-P1-079).
      uniqueIndex('source_cv_file_key')
        .on(t.workspaceId, t.candidateId, t.blobFileId)
        .where(sql`${t.kind} = 'cv'`),
      tenantPolicy('source_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// One run of evidence mapping (AIV-P1-027) for a candidate, a job and its approved rubric version, with the prompt and
// model it ran on and its "What would change this" list. Runs are never deleted when a new version is mapped: earlier
// runs and their items stay for audit, and reads take the newest run per candidate and job.
export const mapping = evidence
  .table(
    'mapping',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      // The jobs module's job and rubric version ids: opaque, no foreign key across modules.
      jobId: uuid('job_id').notNull(),
      rubricVersionId: uuid('rubric_version_id').notNull(),
      promptVersion: text('prompt_version').notNull(),
      model: text().notNull(),
      // Up to three checks plus each second-source check (AIV-P1-273), at most one per rubric competency, each closing a
      // gap or a capped item of this run; the text is candidate data (never logged).
      changes: jsonb().$type<StoredChange[]>().notNull(),
      // Sources left out of the model call as too long to read automatically (AIV-P2-062).
      tooLongSourceIds: uuid('too_long_source_ids')
        .array()
        .notNull()
        .default(sql`'{}'`),
      // Links dropped because their quote is not in their source (AIV-P1-156); a count, never the quote.
      uncitedLinkCount: integer('uncited_link_count').notNull().default(0),
      // Each source sent to the model, its fingerprint (a hash) and the links the model gave for it, spans only, so the
      // next run reuses them while the source is unchanged (AIV-P1-260). Empty for runs before it: those map again.
      sources: jsonb().$type<RunSource[]>().notNull().default([]),
      // A hash of everything the run stored but its ids and time: a re-run that would store the same stores nothing.
      digest: text(),
      createdAt: timestamp('created_at', tz).notNull(),
    },
    (t) => [
      unique('mapping_workspace_id_key').on(t.workspaceId, t.id),
      index('mapping_candidate_job_idx').on(t.workspaceId, t.candidateId, t.jobId, t.createdAt),
      // One check per competency at most, and a rubric has at most 100 (weights 1 to 100, a total of 100 checked
      // by the jobs module's assertValidCompetencies).
      check('mapping_changes_check', sql`jsonb_array_length(${t.changes}) <= 100`),
      check('mapping_uncited_link_count_check', sql`${t.uncitedLinkCount} >= 0`),
      tenantPolicy('mapping_tenant_isolation', t.workspaceId),
      jobScopePolicy('mapping_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// A candidate's evidence mapping for a job that failed for good (AIV-P1-165): an answer no redelivery can fix, or the
// last delivery. Written in its own transaction, since the delivery's rolls back; a later run's success deletes it, and
// so does a person's "Try again" on a `failed` one. The recruiter sees "Could not assess" until then, or for a `refused`
// one (AIV-P1-167) "Not assessed automatically", with no retry.
export const mappingFailure = evidence
  .table(
    'mapping_failure',
    {
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      // The jobs module's job id: opaque, no foreign key across modules.
      jobId: uuid('job_id').notNull(),
      failedAt: timestamp('failed_at', tz).notNull(),
      reason: text({ enum: MAPPING_FAILURE_REASONS }).notNull().default('failed'),
    },
    (t) => [
      primaryKey({ name: 'mapping_failure_pkey', columns: [t.workspaceId, t.candidateId, t.jobId] }),
      // Must list exactly MAPPING_FAILURE_REASONS (domain/mapping.ts); changing it needs a new migration.
      check('mapping_failure_reason_check', sql`${t.reason} in ('failed', 'refused', 'budget')`),
      tenantPolicy('mapping_failure_tenant_isolation', t.workspaceId),
      jobScopePolicy('mapping_failure_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// Links, repositories and profiles of a held person (AIV-P2-160): kept at arrival and CV parse, read on release.
// `address` and `input` are candidate personal data: never log a row.
export const keptRead = evidence
  .table(
    'kept_read',
    {
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      kind: text({ enum: ['repository', 'link', 'profile'] }).notNull(),
      address: text().notNull(),
      input: jsonb().$type<Record<string, unknown>>().notNull(),
      keptAt: timestamp('kept_at', tz).notNull(),
    },
    (t) => [
      primaryKey({ name: 'kept_read_pkey', columns: [t.workspaceId, t.candidateId, t.kind, t.address] }),
      tenantPolicy('kept_read_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

export const item = evidence
  .table(
    'item',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      excerpt: text().notNull(),
      excerptSpan: text('excerpt_span'),
      provenance: text({ enum: PROVENANCES }).notNull(),
      strength: text({ enum: STRENGTHS }).notNull(),
      limit: text('limit_statement').notNull(),
      // A CV role's dates as written and their page (AIV-P1-251); null on every other item.
      dateExcerpt: text('date_excerpt'),
      dateExcerptSpan: text('date_excerpt_span'),
      synthetic: boolean().notNull(),
      createdAt: timestamp('created_at', tz).notNull(),
      // The mapping run that cited this excerpt (AIV-P1-027); null for an item recorded from its source.
      mappingId: uuid('mapping_id'),
      // The excerpt's words, for search only: no read selects them. Stored, because working them out for each search took
      // 1.2 s over 20,000 items, and the search on stored words about 20 ms (PR #2196). No GIN index: `@@` is not leakproof, so under row-level
      // security PostgreSQL never uses one for the app role; `item_candidate_idx` finds the member's candidates' items.
      searchWords: tsvector('search_words').generatedAlwaysAs((): SQL => searchWords(item.excerpt)),
    },
    (t) => [
      foreignKey({
        name: 'item_mapping_fk',
        columns: [t.workspaceId, t.mappingId],
        foreignColumns: [mapping.workspaceId, mapping.id],
      }),
      // Includes the workspace and candidate, so an item cannot cite another workspace's or candidate's source.
      foreignKey({
        name: 'item_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      }).onUpdate('cascade'),
      unique('item_workspace_id_key').on(t.workspaceId, t.id),
      index('item_candidate_idx').on(t.workspaceId, t.candidateId, t.createdAt, t.id),
      // Must list exactly PROVENANCES and STRENGTHS (domain/evidence.ts); changing them needs a new migration.
      check(
        'item_provenance_check',
        sql`${t.provenance} in ('corroborated', 'submitted', 'claim', 'contradictory', 'awaiting-defence')`,
      ),
      check('item_strength_check', sql`${t.strength} in ('strong', 'medium', 'supporting', 'claim')`),
      // The domain's checkItem rules again, so no write path can store a claim above Supporting or an item with no limit.
      check(
        'item_claim_strength_check',
        sql`${t.provenance} not in ('claim', 'awaiting-defence') or ${t.strength} in ('supporting', 'claim')`,
      ),
      check('item_limit_check', sql`btrim(${t.limit}) <> ''`),
      check('item_excerpt_check', sql`btrim(${t.excerpt}) <> ''`),
      tenantPolicy('item_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

export const competencyLink = evidence
  .table(
    'competency_link',
    {
      workspaceId: uuid('workspace_id').notNull(),
      itemId: uuid('item_id').notNull(),
      // The jobs module's job and competency ids: opaque, no foreign key across modules.
      jobId: uuid('job_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
      // 0 until the item is mapped to a level (AIV-P1-027); 0 adds nothing to a score.
      level: smallint().notNull().default(0),
    },
    (t) => [
      primaryKey({ name: 'competency_link_pkey', columns: [t.workspaceId, t.itemId, t.competencyId] }),
      foreignKey({
        name: 'competency_link_item_fk',
        columns: [t.workspaceId, t.itemId],
        foreignColumns: [item.workspaceId, item.id],
      }),
      index('competency_link_job_idx').on(t.workspaceId, t.jobId),
      check('competency_link_level_check', sql`${t.level} between 0 and 5`),
      tenantPolicy('competency_link_tenant_isolation', t.workspaceId),
      jobScopePolicy('competency_link_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// "Also submitted by another applicant" (AIV-P1-071): two different candidates' near-duplicate sources, both in this
// workspace (the foreign keys include it). Neutral; a person resolves it with a reason, audited.
export const duplicateFlag = evidence
  .table(
    'duplicate_flag',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      otherSourceId: uuid('other_source_id').notNull(),
      otherCandidateId: uuid('other_candidate_id').notNull(),
      similarity: doublePrecision().notNull(),
      resolution: text({ enum: DUPLICATE_RESOLUTIONS }),
      resolvedBy: uuid('resolved_by'),
      resolvedAt: timestamp('resolved_at', tz),
      createdAt: timestamp('created_at', tz).notNull(),
    },
    (t) => [
      foreignKey({
        name: 'duplicate_flag_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      }).onUpdate('cascade'),
      foreignKey({
        name: 'duplicate_flag_other_source_fk',
        columns: [t.workspaceId, t.otherSourceId, t.otherCandidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      }).onUpdate('cascade'),
      unique('duplicate_flag_pair_key').on(t.workspaceId, t.sourceId, t.otherSourceId),
      index('duplicate_flag_candidate_idx').on(t.workspaceId, t.candidateId),
      index('duplicate_flag_other_candidate_idx').on(t.workspaceId, t.otherCandidateId),
      check('duplicate_flag_candidates_check', sql`${t.candidateId} <> ${t.otherCandidateId}`),
      check('duplicate_flag_similarity_check', sql`${t.similarity} between 0 and 1`),
      // Must list exactly DUPLICATE_RESOLUTIONS (domain/fingerprint.ts); changing it needs a new migration.
      check(
        'duplicate_flag_resolution_check',
        sql`${t.resolution} in ('shared_group_project', 'same_template', 'needs_follow_up')`,
      ),
      // Resolved means a reason, a person and a time, together.
      check(
        'duplicate_flag_resolved_check',
        sql`(${t.resolution} is null) = (${t.resolvedBy} is null) and (${t.resolution} is null) = (${t.resolvedAt} is null)`,
      ),
      tenantPolicy('duplicate_flag_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A GitHub repository read (AIV-P1-026): who commits are matched to, and what was measured. The login and emails are
// candidate personal data (PERSONAL_DATA_FIELDS). Measured columns stay null until the read succeeds.
export const repositoryRead = evidence
  .table(
    'repository_read',
    {
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      // The normalised https://github.com/<owner>/<repo> (domain/repository.ts), so spellings of one repository match.
      url: text().notNull(),
      // Null when the candidate supplied no login (AIV-P1-076): commits then match by the emails only.
      githubLogin: text('github_login'),
      loginFromProof: boolean('login_from_proof').notNull().default(false),
      loginMatched: boolean('login_matched').notNull().default(false),
      emails: text().array().notNull(),
      // Set when a GitHub profile in a CV led to the read (AIV-P1-112); it never changes how authorship is judged.
      via: text({ enum: REPOSITORY_VIAS }),
      status: text({ enum: REPOSITORY_READ_STATUSES }).notNull(),
      totalCommits: integer('total_commits'),
      authoredCommits: integer('authored_commits'),
      generatedOnlyCommits: integer('generated_only_commits'),
      generatedChecked: integer('generated_checked'),
      commitsTruncated: boolean('commits_truncated'),
      languages: jsonb().$type<Record<string, number>>(),
      pushedAt: timestamp('pushed_at', tz),
      hasTests: boolean('has_tests'),
      hasCi: boolean('has_ci'),
      // The skill-signal scan's coverage (AIV-P1-072): files counted outside ignored paths, and the first gap, if any.
      filesInspected: integer('files_inspected'),
      coverageGap: text('coverage_gap', { enum: COVERAGE_GAPS }),
      // The classifier version that found the stored signals (SKILL_SIGNALS_VERSION, AIV-P1-182); reads made before the
      // column existed read as 1, so the refresh re-reads them.
      skillSignalsVersion: integer('skill_signals_version').notNull().default(1),
      // The GitHub reader app could not get a token (AIV-P1-259): a pending read waiting on Credalent's access, not on
      // the candidate's repository. Cleared when the read finishes.
      readerAppUnavailable: boolean('reader_app_unavailable').notNull().default(false),
      // The candidate's own files chosen to read (AIV-P1-193): the commit and, per competency, the paths read and how
      // many eligible ones the caps skipped. Paths of their repository, never file contents; null until read.
      codeSelection: jsonb('code_selection').$type<CodeSelection>(),
    },
    (t) => [
      primaryKey({ name: 'repository_read_pkey', columns: [t.workspaceId, t.sourceId] }),
      // One read per candidate and repository, whichever path or spelling the link came by (AIV-P1-076).
      unique('repository_read_candidate_url_key').on(t.workspaceId, t.candidateId, t.url),
      foreignKey({
        name: 'repository_read_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      }).onUpdate('cascade'),
      // Must list exactly REPOSITORY_READ_STATUSES (domain/repository.ts); changing it needs a new migration.
      check('repository_read_status_check', sql`${t.status} in ('pending', 'read', 'not_accessible', 'fork')`),
      // A read repository has its numbers; generated-only commits are a subset of the checked authored ones.
      check(
        'repository_read_counts_check',
        sql`${t.status} <> 'read' or (${t.authoredCommits} between 0 and ${t.totalCommits}
          and ${t.generatedChecked} between 0 and ${t.authoredCommits}
          and ${t.generatedOnlyCommits} between 0 and ${t.generatedChecked})`,
      ),
      // Must list exactly COVERAGE_GAPS (domain/skill-signals/classify.ts); changing it needs a new migration.
      check(
        'repository_read_coverage_gap_check',
        sql`${t.coverageGap} in ('unreadable', 'rate_limited', 'truncated_listing', 'file_cap', 'oversized_file')`,
      ),
      check('repository_read_files_inspected_check', sql`${t.filesInspected} >= 0`),
      check('repository_read_skill_signals_version_check', sql`${t.skillSignalsVersion} >= 1`),
      // Must list exactly REPOSITORY_VIAS (domain/repository.ts); changing it needs a new migration.
      check('repository_read_via_check', sql`${t.via} in ('cv_profile')`),
      tenantPolicy('repository_read_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A GitHub profile a CV links (AIV-P1-112), expanded by the worker into repository reads. The login is candidate
// personal data: never in an event or a log line. No foreign keys across modules: opaque ids.
export const profileExpansion = evidence
  .table(
    'profile_expansion',
    {
      workspaceId: uuid('workspace_id').notNull(),
      id: uuid().notNull(),
      candidateId: uuid('candidate_id').notNull(),
      login: text().notNull(),
      synthetic: boolean().notNull(),
      status: text({ enum: PROFILE_EXPANSION_STATUSES }).notNull(),
      queued: integer(),
      // As on repository_read (AIV-P1-259): pending because the reader app is unavailable; cleared on settle.
      readerAppUnavailable: boolean('reader_app_unavailable').notNull().default(false),
    },
    (t) => [
      primaryKey({ name: 'profile_expansion_pkey', columns: [t.workspaceId, t.id] }),
      // One expansion per candidate and profile, so a re-parse or a redelivery expands it once.
      unique('profile_expansion_candidate_login_key').on(t.workspaceId, t.candidateId, t.login),
      // Must list exactly PROFILE_EXPANSION_STATUSES (domain/repository.ts); changing it needs a new migration.
      check('profile_expansion_status_check', sql`${t.status} in ('pending', 'expanded', 'not_expandable')`),
      tenantPolicy('profile_expansion_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A pull request the candidate authored, merged into a repository they do not own (AIV-P1-026); one evidence item each.
export const mergedPullRequest = evidence
  .table(
    'merged_pull_request',
    {
      workspaceId: uuid('workspace_id').notNull(),
      itemId: uuid('item_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      // owner/name on GitHub.
      repository: text().notNull(),
      number: integer().notNull(),
      mergedAt: timestamp('merged_at', tz).notNull(),
      // The merging account's login; null when GitHub no longer names it (a deleted account).
      mergedBy: text('merged_by'),
      authorLogin: text('author_login'),
      selfMerged: boolean('self_merged').notNull(),
    },
    (t) => [
      primaryKey({ name: 'merged_pull_request_pkey', columns: [t.workspaceId, t.itemId] }),
      foreignKey({
        name: 'merged_pull_request_item_fk',
        columns: [t.workspaceId, t.itemId],
        foreignColumns: [item.workspaceId, item.id],
      }),
      // A pull request is one item per candidate, however many of their repositories are read.
      unique('merged_pull_request_candidate_key').on(t.workspaceId, t.candidateId, t.repository, t.number),
      tenantPolicy('merged_pull_request_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// An evidence request (AIV-P1-037): one open request per candidate per job, with its follow-up policy. The message
// and each item's claim text are candidate personal data (never logged).
export const request = evidence
  .table(
    'request',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      // Opaque ids of the candidates and jobs modules, and the identity user who created it.
      candidateId: uuid('candidate_id').notNull(),
      jobId: uuid('job_id').notNull(),
      requestedBy: uuid('requested_by').notNull(),
      message: text(),
      status: text({ enum: REQUEST_STATUSES }).notNull(),
      followUpAfterDays: smallint('follow_up_after_days').notNull().default(DEFAULT_FOLLOW_UP.afterDays),
      followUpMaxCount: smallint('follow_up_max_count').notNull().default(DEFAULT_FOLLOW_UP.maxCount),
      // Automatic reminders sent (AIV-P1-040): moved one slot at a time, so each is sent at most once.
      followUpsSent: smallint('follow_ups_sent').notNull().default(0),
      sentAt: timestamp('sent_at', tz),
      // How it was sent (AIV-P1-204); a draft keeps the default until it is sent.
      sentChannel: text('sent_channel', { enum: REQUEST_CHANNELS }).notNull().default('email'),
      createdAt: timestamp('created_at', tz).notNull(),
      // When the worker turned the sent answers into evidence (AIV-P1-042); null before, and for a request not answered.
      ingestedAt: timestamp('ingested_at', tz),
      // The notifications module's id of the request's latest email (AIV-P1-170): only its own failure is recorded.
      emailMessageId: uuid('email_message_id'),
      // That email was not delivered, and how (AIV-P1-170); null while none failed. The status stays as it was.
      deliveryFailedAt: timestamp('delivery_failed_at', tz),
      deliveryFailure: text('delivery_failure', { enum: DELIVERY_FAILURES }),
      // The repository read (a CV-profile source held by the authorship cap) whose GitHub login the request asks the
      // candidate to confirm (AIV-P1-187), and the login she confirmed: her own claim, which never lifts the cap.
      loginSourceId: uuid('login_source_id'),
      confirmedLogin: text('confirmed_login'),
      // Which parts of the "Practical facts" block the request asks (AIV-P2-163): names only, never a value. Her answers
      // go to intake's practical facts when she sends, so this module never holds them.
      factsAsked: text('facts_asked')
        .array()
        .$type<FactAsk[]>()
        .notNull()
        .default(sql`'{}'::text[]`),
    },
    (t) => [
      // Slow-list indexes (owner, 17 Dec 2026): a job's open requests (openForJobs, Inbox and My desk).
      index('request_job_idx').on(t.workspaceId, t.jobId),
      unique('request_workspace_id_key').on(t.workspaceId, t.id),
      // One open request per candidate per job; a closed one may be followed by a new one.
      uniqueIndex('request_open_key')
        .on(t.workspaceId, t.candidateId, t.jobId)
        .where(sql`${t.status} <> 'closed'`),
      // Must list exactly REQUEST_STATUSES (domain/request.ts); changing it needs a new migration.
      check('request_status_check', sql`${t.status} in ('draft', 'sent', 'opened', 'answered', 'quiet', 'closed')`),
      check('request_sent_check', sql`(${t.status} = 'draft') = (${t.sentAt} is null) or ${t.status} = 'closed'`),
      // Never more than two automatic reminders (AIV-P1-040), and never more sent than the request allows.
      check(
        'request_follow_up_check',
        sql`${t.followUpAfterDays} >= 1 and ${t.followUpMaxCount} between 0 and 2 and ${t.followUpsSent} between 0 and ${t.followUpMaxCount}`,
      ),
      // Must list exactly REQUEST_CHANNELS. A link request is followed up too (AIV-P2-163): reminders reach the
      // candidate's email on file, and with none it goes quiet on the same schedule.
      check('request_sent_channel_check', sql`${t.sentChannel} in ('email', 'link')`),
      // Must list exactly DELIVERY_FAILURES; a failure always has its time.
      check(
        'request_delivery_check',
        sql`(${t.deliveryFailure} is null) = (${t.deliveryFailedAt} is null) and (${t.deliveryFailure} is null or ${t.deliveryFailure} in ('failed', 'bounced'))`,
      ),
      // A confirmed login answers the login item only, and is one GitHub would accept, lower-cased (confirmedLoginOf).
      check(
        'request_confirmed_login_check',
        sql`${t.confirmedLogin} is null or (${t.loginSourceId} is not null and ${t.confirmedLogin} ~ '^[a-z0-9]([a-z0-9]|-[a-z0-9]){0,38}$' and length(${t.confirmedLogin}) <= 39)`,
      ),
      // Must list exactly FACT_ASKS (domain/questions.ts).
      check(
        'request_facts_asked_check',
        sql`${t.factsAsked} <@ array['salary', 'notice', 'rightToWork', 'location', 'shifts']::text[]`,
      ),
      tenantPolicy('request_tenant_isolation', t.workspaceId),
      jobScopePolicy('request_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// One line per open claim the request asks about: the competency and the claim's own words.
export const requestItem = evidence
  .table(
    'request_item',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
      // A claim item rests on an evidence item; a competency ask (AIV-P1-455) on none, and `claim` holds the approved
      // rubric's "Evidence expected" line. A link item (AIV-P1-500) rests on an unreadable CV-link source: `sourceId` is
      // that source and also its key in `competencyId` (so answers key on it), and `claim` stays empty: the address
      // is candidate personal data, read from `link_read` when shown.
      kind: text({ enum: REQUEST_ITEM_KINDS }).notNull().default('claim'),
      itemId: uuid('item_id'),
      sourceId: uuid('source_id'),
      claim: text().notNull(),
      // A person's wording of a claim or ask on the draft (AIV-P2-163): the upload page shows it in place of `claim`.
      wording: text(),
      // What a person asked this claim or ask to be shown with (AIV-P1-561): the answer's source kind follows it.
      asksFor: text('asks_for', { enum: ASKS_FOR_KEYS }),
      // The skills this item asks to be shown (AIV-P1-564): ids, names and expected work as the rubric words them.
      skills: jsonb().$type<SkillAsk[]>(),
    },
    (t) => [
      primaryKey({ name: 'request_item_pkey', columns: [t.workspaceId, t.requestId, t.competencyId] }),
      // WORDING_MAX (domain/questions.ts), trimmed; never on a link item, whose address is the candidate's.
      check(
        'request_item_wording_check',
        sql`${t.wording} is null or (${t.kind} <> 'link' and length(${t.wording}) between 1 and 500 and ${t.wording} = btrim(${t.wording}))`,
      ),
      // Must list exactly ASKS_FOR_KEYS (domain/credentials.ts); never on a link item.
      check(
        'request_item_asks_for_check',
        sql`${t.asksFor} is null or (${t.kind} <> 'link' and ${t.asksFor} in ('take_home', 'test_result', 'portfolio', 'certificate'))`,
      ),
      // SKILL_REQUIREMENTS_MAX (jobs): never on a link item.
      check(
        'request_item_skills_check',
        sql`${t.skills} is null or (${t.kind} <> 'link' and jsonb_typeof(${t.skills}) = 'array' and jsonb_array_length(${t.skills}) between 1 and 50)`,
      ),
      // Must list exactly REQUEST_ITEM_KINDS (domain/request.ts); changing it needs a new migration.
      check('request_item_kind_check', sql`${t.kind} in ('claim', 'ask', 'link')`),
      check(
        'request_item_shape_check',
        sql`(${t.kind} = 'claim') = (${t.itemId} is not null) and (${t.kind} = 'link') = (${t.sourceId} is not null) and (${t.kind} <> 'link' or (${t.competencyId} = ${t.sourceId} and ${t.claim} = ''))`,
      ),
      // At most one item per source per request: the key (`competency_id = source_id` for a link, by the shape check).
      // `source` is keyed by id alone; the application reads it in the same workspace (link store `find`).
      foreignKey({ name: 'request_item_source_fk', columns: [t.sourceId], foreignColumns: [source.id] }).onDelete(
        'cascade',
      ),
      foreignKey({
        name: 'request_item_request_fk',
        columns: [t.workspaceId, t.requestId],
        foreignColumns: [request.workspaceId, request.id],
      }).onDelete('cascade'),
      foreignKey({
        name: 'request_item_item_fk',
        columns: [t.workspaceId, t.itemId],
        foreignColumns: [item.workspaceId, item.id],
      }),
      tenantPolicy('request_item_tenant_isolation', t.workspaceId),
      parentScopePolicy('request_item_job_scope', t.requestId, request),
    ],
  )
  .enableRLS();

// The upload portal's link (AIV-P1-041): only the SHA-256 of the token is stored, so a database read cannot open it.
export const portalToken = evidence
  .table(
    'portal_token',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      tokenHash: text('token_hash').notNull(),
      expiresAt: timestamp('expires_at', tz).notNull(),
      createdAt: timestamp('created_at', tz).notNull(),
    },
    (t) => [
      primaryKey({ name: 'portal_token_pkey', columns: [t.workspaceId, t.requestId] }),
      unique('portal_token_hash_key').on(t.tokenHash),
      foreignKey({
        name: 'portal_token_request_fk',
        columns: [t.workspaceId, t.requestId],
        foreignColumns: [request.workspaceId, request.id],
      }).onDelete('cascade'),
      check('portal_token_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
      tenantPolicy('portal_token_tenant_isolation', t.workspaceId),
      parentScopePolicy('portal_token_job_scope', t.requestId, request),
      // The portal's one cross-workspace read: aivera_public finds a token's workspace by its hash (grants.sql), and
      // everything else is read in that workspace's scoped transaction. Reads only, as that role only, and only the
      // row whose hash the transaction set in `app.portal_token_hash`: the role can never list the links.
      pgPolicy('portal_token_public_read', {
        as: 'permissive',
        for: 'select',
        using: sql`current_user = 'aivera_public' and ${t.tokenHash} = nullif(current_setting('app.portal_token_hash', true), '')`,
      }),
    ],
  )
  .enableRLS();

// What the candidate gave for one request item on the portal (AIV-P1-041): a link, an uploaded file (a `portal` file
// of the files module, an opaque id), a short note (AIV-P1-286), or "rather in the interview". Saved as a draft, then
// sent; candidate personal data.
export const requestAnswer = evidence
  .table(
    'request_answer',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
      link: text(),
      fileId: uuid('file_id'),
      interview: boolean().notNull(),
      note: text(),
      updatedAt: timestamp('updated_at', tz).notNull(),
    },
    (t) => [
      primaryKey({ name: 'request_answer_pkey', columns: [t.workspaceId, t.requestId, t.competencyId] }),
      foreignKey({
        name: 'request_answer_item_fk',
        columns: [t.workspaceId, t.requestId, t.competencyId],
        foreignColumns: [requestItem.workspaceId, requestItem.requestId, requestItem.competencyId],
      }).onDelete('cascade'),
      check(
        'request_answer_link_check',
        sql`${t.link} is null or (length(${t.link}) <= 2048 and ${t.link} ~ '^https?://')`,
      ),
      // NOTE_MAX (domain/request.ts), trimmed and not empty.
      check(
        'request_answer_note_check',
        sql`${t.note} is null or (length(${t.note}) between 1 and 2000 and ${t.note} = btrim(${t.note}))`,
      ),
      tenantPolicy('request_answer_tenant_isolation', t.workspaceId),
      parentScopePolicy('request_answer_job_scope', t.requestId, request),
    ],
  )
  .enableRLS();

// A recruiter's own question on an evidence request, or a work sample for one competency of the approved rubric
// (AIV-P2-163). Not keyed on a competency: never evidence. Changed only while the request is a draft, so the row a sent
// request holds is the question as the candidate was sent it (the work sample's task snapshot).
export const requestQuestion = evidence
  .table(
    'request_question',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      id: uuid().notNull(),
      position: smallint().notNull(),
      type: text({ enum: QUESTION_TYPES }).notNull(),
      label: text().notNull(),
      help: text(),
      required: boolean().notNull(),
      options: text().array(),
      // A work sample's competency (the jobs module's opaque id), task, suggested minutes and AI-use policy.
      competencyId: uuid('competency_id'),
      task: text(),
      minutes: smallint(),
      aiPolicy: text('ai_policy', { enum: AI_POLICIES }),
    },
    (t) => [
      primaryKey({ name: 'request_question_pkey', columns: [t.workspaceId, t.requestId, t.id] }),
      unique('request_question_position_key').on(t.workspaceId, t.requestId, t.position),
      foreignKey({
        name: 'request_question_request_fk',
        columns: [t.workspaceId, t.requestId],
        foreignColumns: [request.workspaceId, request.id],
      }).onDelete('cascade'),
      // Mirrors questionSchema (domain/questions.ts): MAX_QUESTIONS, the types, LABEL_MAX (WORK_TITLE_MAX for a work
      // sample), HELP_MAX, OPTIONS_MIN to OPTIONS_MAX, WORK_TASK_MAX, WORK_MINUTES and AI_POLICIES.
      // shortcut: an option's 80-character cap is the schema's only; a check cannot read array elements without a function.
      check('request_question_position_check', sql`${t.position} between 0 and 14`),
      check(
        'request_question_type_check',
        sql`${t.type} in ('short_text', 'long_text', 'single_choice', 'multiple_choice', 'number', 'yes_no', 'file', 'link', 'work_sample')`,
      ),
      check(
        'request_question_label_check',
        sql`${t.label} = btrim(${t.label}) and length(${t.label}) between 1 and (case when ${t.type} = 'work_sample' then 120 else 200 end)`,
      ),
      check(
        'request_question_help_check',
        sql`${t.help} is null or (${t.type} <> 'work_sample' and length(${t.help}) between 1 and 500)`,
      ),
      check(
        'request_question_options_check',
        sql`(${t.type} in ('single_choice', 'multiple_choice')) = (${t.options} is not null) and (${t.options} is null or cardinality(${t.options}) between 2 and 10)`,
      ),
      check(
        'request_question_work_sample_check',
        sql`(${t.type} = 'work_sample') = (${t.competencyId} is not null) and (${t.type} = 'work_sample') = (${t.task} is not null) and (${t.type} = 'work_sample') = (${t.minutes} is not null) and (${t.type} = 'work_sample') = (${t.aiPolicy} is not null) and (${t.task} is null or length(${t.task}) between 1 and 1500) and (${t.minutes} is null or ${t.minutes} in (15, 30, 45)) and (${t.aiPolicy} is null or ${t.aiPolicy} in ('allowed_with_disclosure', 'not_allowed'))`,
      ),
      tenantPolicy('request_question_tenant_isolation', t.workspaceId),
      parentScopePolicy('request_question_job_scope', t.requestId, request),
    ],
  )
  .enableRLS();

// The candidate's answer to one question (AIV-P2-163): text, a number, yes or no, chosen options, a clean `portal` file
// of the files module (an opaque id), a link, a work sample's AI-use disclosure, or "I cannot do this" (`declined`).
// Never evidence: nothing that reads, maps or scores evidence reads this table (architecture rule facts-not-ranking),
// and the ingest of an answered request (portalSubmissions.ts) never reads it. Candidate personal data.
// Named apart from request_answer, the competency items' answers, which the ingest turns into evidence.
export const requestQuestionAnswer = evidence
  .table(
    'request_question_answer',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      questionId: uuid('question_id').notNull(),
      text: text(),
      number: doublePrecision(),
      yesNo: boolean('yes_no'),
      choices: text().array(),
      fileId: uuid('file_id'),
      link: text(),
      declined: boolean().notNull().default(false),
      aiUse: text('ai_use'),
      updatedAt: timestamp('updated_at', tz).notNull(),
      reviewSourceId: uuid('review_source_id'),
      reviewRating: text('review_rating', { enum: REVIEW_RATINGS }),
    },
    (t) => [
      primaryKey({ name: 'request_question_answer_pkey', columns: [t.workspaceId, t.requestId, t.questionId] }),
      foreignKey({
        name: 'request_question_answer_question_fk',
        columns: [t.workspaceId, t.requestId, t.questionId],
        foreignColumns: [requestQuestion.workspaceId, requestQuestion.requestId, requestQuestion.id],
      }).onDelete('cascade'),
      // Mirrors questionAnswerSchema: ANSWER_MAX.work_sample, OPTIONS_MAX, the link's form, DISCLOSURE_MAX.
      // A person's review of a work sample (AIV-P2-114): the source it made and the rating, both or neither.
      check(
        'request_question_answer_review_check',
        sql`(${t.reviewSourceId} is null) = (${t.reviewRating} is null) and (${t.reviewRating} is null or ${t.reviewRating} in ('not_shown', 'partly_shown', 'clearly_shown', 'strongly_shown'))`,
      ),
      check('request_question_answer_text_check', sql`${t.text} is null or length(${t.text}) between 1 and 20000`),
      check(
        'request_question_answer_number_check',
        sql`${t.number} is null or ${t.number} not in ('NaN', 'Infinity', '-Infinity')`,
      ),
      check(
        'request_question_answer_choices_check',
        sql`${t.choices} is null or cardinality(${t.choices}) between 1 and 10`,
      ),
      check(
        'request_question_answer_link_check',
        sql`${t.link} is null or (length(${t.link}) <= 2048 and ${t.link} ~ '^https?://')`,
      ),
      check('request_question_answer_ai_use_check', sql`${t.aiUse} is null or length(${t.aiUse}) between 1 and 2000`),
      // An answer gives something, or declines and gives nothing.
      check(
        'request_question_answer_value_check',
        sql`${t.declined} = (num_nonnulls(${t.text}, ${t.number}, ${t.yesNo}, ${t.choices}, ${t.fileId}, ${t.link}, ${t.aiUse}) = 0)`,
      ),
      tenantPolicy('request_question_answer_tenant_isolation', t.workspaceId),
      parentScopePolicy('request_question_answer_job_scope', t.requestId, request),
    ],
  )
  .enableRLS();

// A listed GitHub profile Credalent could not read (AIV-P1-210), asked for as its own request item with the
// candidate's answer on it: a repository link, or "rather in the interview". At most one per request (the key). It
// names no competency and is never read as evidence (AIV-P1-042 reads request_answer only), so it counts zero. The
// link is candidate personal data.
export const requestProfileItem = evidence
  .table(
    'request_profile_item',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      expansionId: uuid('expansion_id').notNull(),
      link: text(),
      interview: boolean().notNull().default(false),
      updatedAt: timestamp('updated_at', tz),
    },
    (t) => [
      primaryKey({ name: 'request_profile_item_pkey', columns: [t.workspaceId, t.requestId] }),
      foreignKey({
        name: 'request_profile_item_request_fk',
        columns: [t.workspaceId, t.requestId],
        foreignColumns: [request.workspaceId, request.id],
      }).onDelete('cascade'),
      // The seed reset deletes expansions before requests: the item goes with its expansion.
      foreignKey({
        name: 'request_profile_item_expansion_fk',
        columns: [t.workspaceId, t.expansionId],
        foreignColumns: [profileExpansion.workspaceId, profileExpansion.id],
      }).onDelete('cascade'),
      check(
        'request_profile_item_link_check',
        sql`${t.link} is null or (length(${t.link}) <= 2048 and ${t.link} ~ '^https?://')`,
      ),
      tenantPolicy('request_profile_item_tenant_isolation', t.workspaceId),
      parentScopePolicy('request_profile_item_job_scope', t.requestId, request),
    ],
  )
  .enableRLS();

// A source made from what the candidate sent on the portal (AIV-P1-042), one row per competency its ask named: mapping
// links it to those competencies only, and the candidate's deletion request removes exactly these sources.
export const portalSubmission = evidence
  .table(
    'portal_submission',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
    },
    (t) => [
      primaryKey({ name: 'portal_submission_pkey', columns: [t.workspaceId, t.sourceId, t.competencyId] }),
      foreignKey({
        name: 'portal_submission_request_fk',
        columns: [t.workspaceId, t.requestId],
        foreignColumns: [request.workspaceId, request.id],
      }).onDelete('cascade'),
      foreignKey({
        name: 'portal_submission_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      })
        .onDelete('cascade')
        .onUpdate('cascade'),
      index('portal_submission_request_idx').on(t.workspaceId, t.requestId),
      tenantPolicy('portal_submission_tenant_isolation', t.workspaceId),
      parentScopePolicy('portal_submission_job_scope', t.requestId, request),
    ],
  )
  .enableRLS();

// What one file of a read repository showed about a skill (AIV-P1-072): the path and a sanitised detail, never the
// file's contents, which are read in memory and dropped. Replaced on every read of the source.
export const repositorySkillSignal = evidence
  .table(
    'repository_skill_signal',
    {
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      position: integer().notNull(),
      skill: text().notNull(),
      path: text().notNull(),
      kind: text({ enum: SIGNAL_KINDS }).notNull(),
      weight: text({ enum: SIGNAL_WEIGHTS }).notNull(),
      detail: text().notNull(),
    },
    (t) => [
      primaryKey({ name: 'repository_skill_signal_pkey', columns: [t.workspaceId, t.sourceId, t.position] }),
      foreignKey({
        name: 'repository_skill_signal_read_fk',
        columns: [t.workspaceId, t.sourceId],
        foreignColumns: [repositoryRead.workspaceId, repositoryRead.sourceId],
      }),
      // Must list exactly SIGNAL_KINDS and SIGNAL_WEIGHTS (domain/skill-signals/classify.ts).
      check('repository_skill_signal_kind_check', sql`${t.kind} in ('manifest', 'config', 'path', 'readme')`),
      check('repository_skill_signal_weight_check', sql`${t.weight} in ('code', 'declaration')`),
      check('repository_skill_signal_detail_check', sql`char_length(${t.detail}) <= 160`),
      tenantPolicy('repository_skill_signal_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A read repository's grade for one target skill of one rubric version's competency (AIV-P1-072), with up to six
// citations. NO_EVIDENCE and UNABLE_TO_VERIFY are never a negative signal (AGENTS.md 1.6).
export const repositorySkillGrade = evidence
  .table(
    'repository_skill_grade',
    {
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      // The jobs module's rubric version and competency ids: opaque, no foreign key across modules.
      rubricVersionId: uuid('rubric_version_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
      skill: text().notNull(),
      grade: text({ enum: SKILL_GRADES }).notNull(),
      reason: text({ enum: GRADE_REASONS }).notNull(),
      citations: jsonb().$type<Citation[]>().notNull(),
    },
    (t) => [
      primaryKey({
        name: 'repository_skill_grade_pkey',
        columns: [t.workspaceId, t.sourceId, t.rubricVersionId, t.competencyId, t.skill],
      }),
      foreignKey({
        name: 'repository_skill_grade_read_fk',
        columns: [t.workspaceId, t.sourceId],
        foreignColumns: [repositoryRead.workspaceId, repositoryRead.sourceId],
      }),
      index('repository_skill_grade_rubric_idx').on(t.workspaceId, t.rubricVersionId),
      // Must list exactly SKILL_GRADES and GRADE_REASONS (domain/skill-signals/classify.ts).
      check(
        'repository_skill_grade_grade_check',
        sql`${t.grade} in ('STRONG', 'PARTIAL', 'NO_EVIDENCE', 'UNABLE_TO_VERIFY')`,
      ),
      check(
        'repository_skill_grade_reason_check',
        sql`${t.reason} in ('code_corroborated', 'code_files', 'declaration_only', 'single_code_file', 'not_found',
          'not_detectable', 'unreadable', 'rate_limited', 'truncated_listing', 'file_cap', 'oversized_file')`,
      ),
      check('repository_skill_grade_citations_check', sql`jsonb_array_length(${t.citations}) <= 6`),
      tenantPolicy('repository_skill_grade_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A rubric competency nothing backs after a mapping run (AIV-P1-027): evidence to request (AIV-P1-037), never negative
// evidence and never a reason to reject (AGENTS.md 1.6).
export const evidenceGap = evidence
  .table(
    'evidence_gap',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      mappingId: uuid('mapping_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
      kind: text({ enum: GAP_KINDS }).notNull(),
      // The repository scan's coverage behind `not_found` or `unable_to_verify`; null for `no_evidence`.
      filesInspected: integer('files_inspected'),
      coverageReason: text('coverage_reason', { enum: GRADE_REASONS }),
    },
    (t) => [
      foreignKey({
        name: 'evidence_gap_mapping_fk',
        columns: [t.workspaceId, t.mappingId],
        foreignColumns: [mapping.workspaceId, mapping.id],
      }),
      unique('evidence_gap_workspace_id_key').on(t.workspaceId, t.id),
      unique('evidence_gap_competency_key').on(t.workspaceId, t.mappingId, t.competencyId),
      // Must list exactly GAP_KINDS (domain/mapping.ts); changing it needs a new migration.
      check('evidence_gap_kind_check', sql`${t.kind} in ('not_found', 'unable_to_verify', 'no_evidence')`),
      check(
        'evidence_gap_coverage_check',
        sql`(${t.kind} = 'no_evidence') = (${t.filesInspected} is null)
          and (${t.filesInspected} is null) = (${t.coverageReason} is null) and ${t.filesInspected} >= 0`,
      ),
      tenantPolicy('evidence_gap_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A CV parse (AIV-P1-025): pending until the worker has read the clean file; then waiting, read, needs_name, parsed, unreadable, refused or failed.
export const cvParse = evidence
  .table(
    'cv_parse',
    {
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      status: text({ enum: CV_PARSE_STATUSES }).notNull(),
      // When the parse was last asked for (its source's creation or a retry); pending past PARSE_GIVE_UP_MS reads failed.
      requestedAt: timestamp('requested_at', tz).notNull().defaultNow(),
      // The CV's work links past MAX_CV_WORK_LINKS, not read (AIV-P1-470): "3 more links in the CV were not read".
      linksNotRead: integer('links_not_read').notNull().default(0),
      // A person asked for the parsed CV to be read again (AIV-P1-703): only its links are read, claims and score stay.
      reread: boolean('reread').notNull().default(false),
      // A person picked the candidate (AIV-P2-251): the model parses the CV even while an application of theirs is held.
      picked: boolean('picked').notNull().default(false),
      // The reader version that queued the CV's links, and how many of them were new (AIV-P1-703): null until a read ends,
      // and `links_queued` again from the moment a person asks for a re-read, so a re-read that failed leaves it null.
      linksVersion: text('links_version'),
      linksQueued: integer('links_queued'),
      // The finished read, for the same file uploaded again (AIV-P1-754): the reader version and the file's SHA-256, and
      // the CV's text, layout and extraction (none until the model parsed it). Personal data: never log it. `json`, as jsonb refuses a NUL in a CV's text.
      readKey: text('read_key'),
      read: json('read').$type<KeptRead>(),
    },
    (t) => [
      // Slow-list indexes (owner, 17 Dec 2026): the newest parse per candidate (newestPerCandidate, Inbox and My desk).
      index('cv_parse_candidate_idx').on(t.workspaceId, t.candidateId, t.sourceId),
      index('cv_parse_read_key_idx')
        .on(t.workspaceId, t.readKey)
        .where(sql`${t.readKey} is not null`),
      primaryKey({ name: 'cv_parse_pkey', columns: [t.workspaceId, t.sourceId] }),
      foreignKey({
        name: 'cv_parse_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      }).onUpdate('cascade'),
      // Must list exactly CV_PARSE_STATUSES (domain/cv.ts); changing it needs a new migration.
      check(
        'cv_parse_status_check',
        sql`${t.status} in ('pending', 'waiting', 'read', 'needs_name', 'parsed', 'unreadable', 'refused', 'failed')`,
      ),
      tenantPolicy('cv_parse_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A document's read (AIV-P1-028): pending until the worker has read the clean file; then read, unreadable or failed.
// Its text is held by the source's items (one per page), never here.
export const documentRead = evidence
  .table(
    'document_read',
    {
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      status: text({ enum: DOCUMENT_READ_STATUSES }).notNull(),
    },
    (t) => [
      primaryKey({ name: 'document_read_pkey', columns: [t.workspaceId, t.sourceId] }),
      foreignKey({
        name: 'document_read_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      }).onUpdate('cascade'),
      // Must list exactly DOCUMENT_READ_STATUSES (domain/document.ts); changing it needs a new migration.
      check('document_read_status_check', sql`${t.status} in ('pending', 'read', 'unreadable', 'failed')`),
      tenantPolicy('document_read_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A shipped-product or write-up link's read (AIV-P1-077). `url` is the link exactly as supplied (an http or
// credentialed one is kept to show "We could not open this link" beside it, as text, never as a link) and `title` the
// page's title: candidate personal data, never logged.
export const linkRead = evidence
  .table(
    'link_read',
    {
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      url: text().notNull(),
      status: text({ enum: LINK_READ_STATUSES }).notNull(),
      title: text(),
      // `cv` for a work link written in the candidate's CV (AIV-P1-470), `portal` for one sent on the upload page
      // (AIV-P1-500); null for an apply link or a member's.
      via: text({ enum: LINK_VIAS }),
      // Why a `not_reachable` read could not be read (AIV-P1-470): a closed list, never the server's text.
      failure: text({ enum: LINK_FAILURES }),
    },
    (t) => [
      primaryKey({ name: 'link_read_pkey', columns: [t.workspaceId, t.sourceId] }),
      foreignKey({
        name: 'link_read_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      }).onUpdate('cascade'),
      // One read per candidate and link, so a repeated or redelivered arrival reads it once.
      unique('link_read_candidate_url_key').on(t.workspaceId, t.candidateId, t.url),
      // Must list exactly LINK_READ_STATUSES (domain/link.ts); changing it needs a new migration.
      check('link_read_status_check', sql`${t.status} in ('pending', 'read', 'not_reachable', 'failed')`),
      // Must list exactly LINK_VIAS and LINK_FAILURES (domain/link.ts); changing either needs a new migration.
      check('link_read_via_check', sql`${t.via} in ('cv', 'portal')`),
      check(
        'link_read_failure_check',
        sql`${t.failure} in ('refused_url', 'refused_address', 'robots', 'redirects', 'too_large', 'not_html', 'not_found', 'login_required', 'status', 'timeout', 'network', 'empty')`,
      ),
      tenantPolicy('link_read_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// "Unusual content in this source" (AIV-P1-025, AIV-P1-070): text in a source aimed at an AI or hidden in the file. The
// excerpt quotes the candidate's source: personal data, never logged. A note changes no score, strength or stage.
export const sourceNote = evidence
  .table(
    'source_note',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      reason: text({ enum: NOTE_REASONS }).notNull(),
      excerpt: text().notNull(),
      excerptSpan: text('excerpt_span'),
      createdAt: timestamp('created_at', tz).notNull(),
    },
    (t) => [
      foreignKey({
        name: 'source_note_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      }).onUpdate('cascade'),
      index('source_note_source_idx').on(t.workspaceId, t.sourceId),
      // Must list exactly NOTE_REASONS (domain/cv.ts); changing it needs a new migration.
      check('source_note_reason_check', sql`${t.reason} in ('instruction', 'role_marker', 'tool_call', 'hidden_text')`),
      check('source_note_excerpt_check', sql`btrim(${t.excerpt}) <> ''`),
      tenantPolicy('source_note_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// Two cited items of one mapping run compared (AIV-P1-029): an agreement fact, or a contradiction that shows both items
// as "Contradictory" and keeps them out of the backed score until a person resolves it with a note and a limit. The
// note and limit are candidate data (never logged).
export const comparison = evidence
  .table(
    'comparison',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      // The jobs module's job and competency ids: opaque, no foreign key across modules.
      jobId: uuid('job_id').notNull(),
      mappingId: uuid('mapping_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
      itemId: uuid('item_id').notNull(),
      otherItemId: uuid('other_item_id').notNull(),
      outcome: text({ enum: COMPARISON_OUTCOMES }).notNull(),
      // Rows before AIV-P1-078 were all the numeric pre-check's.
      method: text({ enum: COMPARISON_METHODS }).notNull().default('numeric_precheck'),
      // The identity user who resolved it.
      resolvedBy: uuid('resolved_by'),
      resolvedAt: timestamp('resolved_at', tz),
      resolutionNote: text('resolution_note'),
      resolutionLimit: text('resolution_limit'),
      // The source the person let stand (AIV-P2-063), one of the pair's; null while open or when both stand.
      resolutionStandingSourceId: uuid('resolution_standing_source_id'),
      createdAt: timestamp('created_at', tz).notNull(),
    },
    (t) => [
      foreignKey({
        name: 'comparison_mapping_fk',
        columns: [t.workspaceId, t.mappingId],
        foreignColumns: [mapping.workspaceId, mapping.id],
      }),
      foreignKey({
        name: 'comparison_item_fk',
        columns: [t.workspaceId, t.itemId],
        foreignColumns: [item.workspaceId, item.id],
      }),
      foreignKey({
        name: 'comparison_other_item_fk',
        columns: [t.workspaceId, t.otherItemId],
        foreignColumns: [item.workspaceId, item.id],
      }),
      index('comparison_candidate_job_idx').on(t.workspaceId, t.candidateId, t.jobId),
      index('comparison_mapping_idx').on(t.workspaceId, t.mappingId),
      // A pair already compared, and the comparisons an item leads (AIV-P2-061).
      index('comparison_items_idx').on(t.itemId, t.otherItemId),
      // Must list exactly COMPARISON_OUTCOMES (domain/corroboration.ts); changing it needs a new migration.
      check('comparison_outcome_check', sql`${t.outcome} in ('agreement', 'contradiction')`),
      // Must list exactly COMPARISON_METHODS; the AI comparison only ever flags contradictions (AIV-P1-078).
      check(
        'comparison_method_check',
        sql`${t.method} in ('numeric_precheck', 'ai') and (${t.method} = 'numeric_precheck' or ${t.outcome} = 'contradiction')`,
      ),
      check('comparison_items_check', sql`${t.itemId} <> ${t.otherItemId}`),
      // Resolved all at once, with a note and a limit, and only a contradiction.
      check(
        'comparison_resolution_check',
        sql`(${t.resolvedAt} is null) = (${t.resolvedBy} is null)
          and (${t.resolvedAt} is null) = (coalesce(btrim(${t.resolutionNote}), '') = '')
          and (${t.resolvedAt} is null) = (coalesce(btrim(${t.resolutionLimit}), '') = '')
          and (${t.resolvedAt} is null or ${t.outcome} = 'contradiction')
          and (${t.resolvedAt} is not null or ${t.resolutionStandingSourceId} is null)`,
      ),
      tenantPolicy('comparison_tenant_isolation', t.workspaceId),
      jobScopePolicy('comparison_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// Handled message ids of the evidence consumers (AIV-P0-015).
export const inbox = inboxTable(evidence);

// Events written in the same transaction as the change; the relay sends them to Service Bus (AIV-P0-014).
export const outbox = outboxTable(evidence);

export const githubProofState = evidence
  .table(
    'github_proof_state',
    {
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      stateHash: text('state_hash').notNull(),
      expiresAt: timestamp('expires_at', tz).notNull(),
      usedAt: timestamp('used_at', tz),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.requestId] }),
      foreignKey({
        columns: [t.workspaceId, t.requestId],
        foreignColumns: [request.workspaceId, request.id],
        name: 'github_proof_state_request_fk',
      }).onDelete('cascade'),
      check('github_state_hash_check', sql`${t.stateHash} ~ '^[0-9a-f]{64}$'`),
      tenantPolicy('github_proof_state_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// One row per sign-in, so a renamed account or a second request records again. Deleting the state or the request removes
// its proof (grants.sql): the app cannot delete one, and changes only the candidate, on a duplicate merge.
export const githubProof = evidence
  .table(
    'github_proof',
    {
      // Its own key: a sign-in never conflicts with an earlier one a merge moved off the request.
      id: uuid().primaryKey().defaultRandom(),
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      accountId: bigint('account_id', { mode: 'number' }).notNull(),
      login: text().notNull(),
      provenAt: timestamp('proven_at', tz).notNull(),
    },
    (t) => [
      index('github_proof_request_idx').on(t.workspaceId, t.requestId),
      index('github_proof_candidate_idx').on(t.workspaceId, t.candidateId),
      foreignKey({
        name: 'github_proof_state_fk',
        columns: [t.workspaceId, t.requestId],
        foreignColumns: [githubProofState.workspaceId, githubProofState.requestId],
      }).onDelete('cascade'),
      check(
        'github_account_check',
        sql`${t.accountId} between 1 and 9007199254740991 and ${t.login} ~ '^[a-z0-9]([a-z0-9]|-[a-z0-9]){0,38}$' and length(${t.login}) <= 39`,
      ),
      tenantPolicy('github_proof_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

export const referenceDetail = evidence
  .table(
    'reference_detail',
    {
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      sourceId: uuid('source_id').primaryKey(),
      jobId: uuid('job_id').notNull(),
      calledRole: text('called_role', { enum: REFERENCE_ROLES }).notNull(),
      relativeLevel: text('relative_level', { enum: REFERENCE_LEVELS }).notNull(),
      overlapFrom: text('overlap_from').notNull(),
      overlapTo: text('overlap_to').notNull(),
      origin: text({ enum: REFERENCE_ORIGINS }).notNull(),
      claims: jsonb().$type<ReferenceClaim[]>().notNull(),
    },
    (t) => [
      foreignKey({
        name: 'reference_detail_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      })
        .onUpdate('cascade')
        .onDelete('cascade'),
      index('reference_detail_candidate_idx').on(t.workspaceId, t.candidateId, t.jobId),
      check('reference_role_check', sql`${t.calledRole} in ('manager','peer','direct_report','client','other')`),
      check('reference_level_check', sql`${t.relativeLevel} in ('more_senior','same_level','more_junior')`),
      check('reference_origin_check', sql`${t.origin} in ('nominated','back_channel')`),
      check(
        'reference_overlap_check',
        sql`${t.overlapFrom} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and ${t.overlapTo} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and ${t.overlapFrom} <= ${t.overlapTo}`,
      ),
      check(
        'reference_claims_check',
        sql`jsonb_typeof(${t.claims}) = 'array' and jsonb_array_length(${t.claims}) between 1 and 100`,
      ),
      tenantPolicy('reference_detail_tenant_isolation', t.workspaceId),
      jobScopePolicy('reference_detail_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// The AI reading of a repository's own files against a job's anchored competency (AIV-P1-194): one per source, job and
// competency, replaced by a newer commit's. The findings hold cited lines, never a whole file.
export const codeReading = evidence
  .table(
    'code_reading',
    {
      workspaceId: uuid('workspace_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      // The jobs module's job and competency ids: opaque, no foreign key across modules.
      jobId: uuid('job_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      status: text({ enum: CODE_READING_STATUSES }).notNull(),
      commitSha: text('commit_sha').notNull(),
      level: smallint(),
      purpose: text({ enum: ['demo', 'coursework', 'production', 'unclear'] }),
      language: text(),
      findings: jsonb().$type<CodeFinding[]>().notNull(),
      limit: text(),
      filesRead: integer('files_read').notNull(),
      filesEligible: integer('files_eligible').notNull(),
      promptVersion: text('prompt_version'),
      model: text(),
      itemId: uuid('item_id'),
      updatedAt: timestamp('updated_at', tz).notNull(),
    },
    (t) => [
      primaryKey({ name: 'code_reading_pkey', columns: [t.workspaceId, t.sourceId, t.jobId, t.competencyId] }),
      // With the candidate, ON UPDATE CASCADE: a duplicate merge moves it with its source.
      foreignKey({
        name: 'code_reading_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      })
        .onUpdate('cascade')
        .onDelete('cascade'),
      index('code_reading_candidate_job_idx').on(t.workspaceId, t.candidateId, t.jobId),
      check(
        'code_reading_status_check',
        sql`${t.status} in ('pending', 'read', 'not_enough_code', 'failed', 'budget')`,
      ),
      check('code_reading_level_check', sql`${t.level} between 1 and 5`),
      tenantPolicy('code_reading_tenant_isolation', t.workspaceId),
      jobScopePolicy('code_reading_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// What a person recorded of a received assessment or certificate (AIV-P1-561): issuer or provider, what it names or
// measured, its date, and for a certificate the issuer's verification link and who confirmed it there. `supports_item_id`
// is the one claim the issuer's record supports. Candidate personal data; it goes with its source.
export const credential = evidence
  .table(
    'credential',
    {
      workspaceId: uuid('workspace_id').notNull(),
      sourceId: uuid('source_id').notNull(),
      candidateId: uuid('candidate_id').notNull(),
      issuer: text().notNull(),
      name: text().notNull(),
      awardedOn: date('awarded_on'),
      verificationUrl: text('verification_url'),
      confirmedBy: uuid('confirmed_by'),
      confirmedAt: timestamp('confirmed_at', tz),
      supportsItemId: uuid('supports_item_id'),
      recordedAt: timestamp('recorded_at', tz).notNull(),
    },
    (t) => [
      primaryKey({ name: 'credential_pkey', columns: [t.workspaceId, t.sourceId] }),
      foreignKey({
        name: 'credential_source_fk',
        columns: [t.workspaceId, t.sourceId, t.candidateId],
        foreignColumns: [source.workspaceId, source.id, source.candidateId],
      })
        .onDelete('cascade')
        .onUpdate('cascade'),
      check(
        'credential_text_check',
        sql`length(${t.issuer}) between 1 and 200 and length(${t.name}) between 1 and 200`,
      ),
      check(
        'credential_url_check',
        sql`${t.verificationUrl} is null or (length(${t.verificationUrl}) <= 2048 and ${t.verificationUrl} ~ '^https://')`,
      ),
      // SAFETY: confirmed only with the issuer's page it was checked on, by a named person (AGENTS.md 1.6).
      check(
        'credential_confirmed_check',
        sql`(${t.confirmedAt} is null) = (${t.confirmedBy} is null) and (${t.confirmedAt} is null or ${t.verificationUrl} is not null)`,
      ),
      tenantPolicy('credential_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();
