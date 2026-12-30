import { inboxTable, outboxTable } from '@credalent/db/outbox';
import { jobScopePolicy, parentScopePolicy, tenantPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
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
} from 'drizzle-orm/pg-core';
import { AI_POLICIES, GUIDE_STATUSES, type GuideGap } from '../domain/guide.ts';
import { STATUSES } from '../domain/interview.ts';
import { ANSWER_FORMATS, ATTEMPT_STATUSES, type OwnCode } from '../domain/liveTask.ts';
import { OFFER_CHANNELS, OFFER_TIMES_MAX } from '../domain/offer.ts';
import { MAX_ROUNDS, ROUND_FORMATS, type RoundPlan } from '../domain/roundPlan.ts';
import { RECOMMENDATIONS, type ScorecardDraft } from '../domain/scorecard.ts';
import { FETCH_STATUSES } from '../domain/teamsTranscript.ts';
import { FINDINGS, PROPOSAL_STATUSES, SUMMARY_STATUSES } from '../domain/summary.ts';
import { LINE_TEXT_MAX, PROPOSAL_NOTES, SPEAKER_ROLES } from '../domain/transcript.ts';

export const interviews = pgSchema('interviews');

// application_id, job_id, candidate_id, interviewer_user_id and rubric_version_id are opaque ids of other modules'
// records: no foreign keys across modules (AGENTS.md 3.3).
export const interview = interviews
  .table(
    'interview',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      applicationId: uuid('application_id').notNull(),
      jobId: uuid('job_id').notNull(),
      // shortcut: candidate_id and application_id are copied when the interview is created; a duplicate merge afterwards
      // (AIV-P1-018) leaves the merged person's id here, and, when both applied to the job, the emptied application's id.
      // Move both in the merge, as evidence's records are, when interviews show names (AIV-P2-002).
      candidateId: uuid('candidate_id').notNull(),
      // The round's number on the job's plan (AIV-P2-095); name and format are copied from the plan when planned, null
      // for an interview planned before plans existed (it reads "Round N").
      round: integer().notNull(),
      roundName: text('round_name'),
      roundFormat: text('round_format', { enum: ROUND_FORMATS }),
      interviewerUserId: uuid('interviewer_user_id').notNull(),
      scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
      status: text({ enum: STATUSES }).notNull(),
      rubricVersionId: uuid('rubric_version_id').notNull(),
      competencyIds: uuid('competency_ids').array().notNull(),
      // The call's meeting link (AIV-P1-197, ADR-019): checked by meetingUrlSchema, never logged.
      meetingUrl: text('meeting_url'),
      // How many times its booked time was moved (AIV-P1-310); the old times are in the audit log.
      timesMoved: integer('times_moved').notNull().default(0),
      // The last day after its time (1, 2, …) its interviewer was reminded of the overdue scorecard (AIV-P2-008); 0 for
      // none. Only a time that has not passed can be set or moved, so it is still 0 then.
      scorecardRemindedDay: integer('scorecard_reminded_day').notNull().default(0),
      createdBy: uuid('created_by').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      unique('interview_workspace_id_key').on(t.workspaceId, t.id),
      // No one-per-application-and-round constraint: a panel round can hold several interviews, one per interviewer.
      index('interview_status_idx').on(t.workspaceId, t.status, t.scheduledAt),
      // Must match MAX_ROUNDS and ROUND_FORMATS (domain/roundPlan.ts) and STATUSES (domain/interview.ts); changing any
      // needs a migration.
      check('interview_round_check', sql`${t.round} between 1 and ${sql.raw(String(MAX_ROUNDS))}`),
      check('interview_round_format_check', sql`${t.roundFormat} in ('video_call', 'phone', 'in_person')`),
      check(
        'interview_status_check',
        sql`${t.status} in ('to_schedule', 'scheduled', 'in_progress', 'scorecard_due', 'completed', 'cancelled')`,
      ),
      // A scheduled interview has a time; one still to schedule has none.
      check(
        'interview_scheduled_at_check',
        sql`(${t.status} <> 'scheduled' or ${t.scheduledAt} is not null) and (${t.status} <> 'to_schedule' or ${t.scheduledAt} is null)`,
      ),
      // Must match MEETING_URL_MAX (domain/meetingLink.ts).
      check('interview_meeting_url_check', sql`char_length(${t.meetingUrl}) <= 2000`),
      tenantPolicy('interview_tenant_isolation', t.workspaceId),
      jobScopePolicy('interview_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// An interviewer's unsubmitted scorecard (AIV-P2-004), one per interview: per competency a rating, a note and the marks
// on its questions, and a recommendation. Nothing reads it to score: the assessment changes only on submit (AIV-P2-006).
// No overall, communication, confidence or attitude column, here or inside `competencies` (domain/scorecard.ts).
export const scorecardDrafts = interviews
  .table(
    'scorecard_drafts',
    {
      interviewId: uuid('interview_id').primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      competencies: jsonb().$type<ScorecardDraft['competencies']>().notNull(),
      recommendation: text({ enum: RECOMMENDATIONS }),
      updatedBy: uuid('updated_by').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      // A draft belongs to an interview of its own workspace and goes when the interview does.
      foreignKey({
        name: 'scorecard_drafts_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      // Must list exactly RECOMMENDATIONS (domain/scorecard.ts); changing it needs a migration.
      check(
        'scorecard_drafts_recommendation_check',
        sql`${t.recommendation} in ('shortlist', 'more_evidence', 'not_recommended')`,
      ),
      tenantPolicy('scorecard_drafts_tenant_isolation', t.workspaceId),
      parentScopePolicy('scorecard_drafts_job_scope', t.interviewId, interview),
    ],
  )
  .enableRLS();

// An interview's guide (AIV-P2-003), written once by the worker after InterviewScheduled.v1: per competency the
// questions, the candidate-facing description and the live task, citing evidence item ids. `gaps` holds questions about
// a candidate's work: it stays here and is never logged or sent in an event (AGENTS.md 1.2).
export const guides = interviews
  .table(
    'guides',
    {
      interviewId: uuid('interview_id').primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      status: text({ enum: GUIDE_STATUSES }).notNull(),
      gaps: jsonb().$type<GuideGap[]>().notNull(),
      promptVersion: text('prompt_version'),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      // A guide belongs to an interview of its own workspace and goes when the interview does.
      foreignKey({
        name: 'guides_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      // Must list exactly GUIDE_STATUSES (domain/guide.ts); changing it needs a migration.
      check('guides_status_check', sql`${t.status} in ('ready', 'no_gaps', 'failed')`),
      // Only a ready guide has questions, and it names the prompt that wrote them.
      check(
        'guides_ready_check',
        sql`(${t.status} = 'ready') = (jsonb_array_length(${t.gaps}) > 0 and ${t.promptVersion} is not null)`,
      ),
      tenantPolicy('guides_tenant_isolation', t.workspaceId),
      parentScopePolicy('guides_job_scope', t.interviewId, interview),
    ],
  )
  .enableRLS();

// A meeting summary a member pasted on an interview (AIV-P1-115). `text` is the interviewer's words about a candidate:
// it stays in this column and is never logged, sent in an event or copied to the audit log (AGENTS.md 1.2).
export const meetingSummaries = interviews
  .table(
    'meeting_summaries',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      interviewId: uuid('interview_id').notNull(),
      authorUserId: uuid('author_user_id').notNull(),
      // Null for a stored transcript's analysis (AIV-P2-101), which reads `transcript_id`'s lines: the call's words stay
      // in one place and go with its purge.
      text: text(),
      transcriptId: uuid('transcript_id'),
      status: text({ enum: SUMMARY_STATUSES }).notNull(),
      unusual: boolean().notNull(),
      promptVersion: text('prompt_version'),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      unique('meeting_summaries_workspace_id_key').on(t.workspaceId, t.id),
      index('meeting_summaries_interview_idx').on(t.workspaceId, t.interviewId, t.createdAt),
      // A summary belongs to an interview of its own workspace and goes when the interview does.
      foreignKey({
        name: 'meeting_summaries_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      // Must list exactly SUMMARY_STATUSES (domain/summary.ts); changing it needs a migration.
      check(
        'meeting_summaries_status_check',
        sql`${t.status} in ('analysing', 'waiting', 'failed', 'refused', 'proposed', 'applied', 'filled', 'declined')`,
      ),
      check('meeting_summaries_text_check', sql`char_length(${t.text}) between 1 and 60000`),
      check('meeting_summaries_source_check', sql`(${t.text} is null) <> (${t.transcriptId} is null)`),
      tenantPolicy('meeting_summaries_tenant_isolation', t.workspaceId),
      parentScopePolicy('meeting_summaries_job_scope', t.interviewId, interview),
    ],
  )
  .enableRLS();

// What a summary proposes for each competency its interview tests: a proposal only. Nothing reads it to score; the
// assessment changes through its own command when a person applies (AGENTS.md 1.5).
export const summaryProposals = interviews
  .table(
    'summary_proposals',
    {
      summaryId: uuid('summary_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
      workspaceId: uuid('workspace_id').notNull(),
      finding: text({ enum: FINDINGS }).notNull(),
      excerpt: text(),
      excerptStart: integer('excerpt_start'),
      excerptEnd: integer('excerpt_end'),
      reason: text(),
      // A stored transcript's excerpt: its line's offset into the call, and why a finding was dropped (AIV-P2-101).
      excerptAtMs: integer('excerpt_at_ms'),
      note: text({ enum: PROPOSAL_NOTES }),
      proposedStrength: text('proposed_strength', { enum: ['claim', 'medium'] }),
      status: text({ enum: PROPOSAL_STATUSES }).notNull(),
    },
    (t) => [
      // One proposal a competency: a second analysis of the same summary can never add a second set.
      primaryKey({ columns: [t.summaryId, t.competencyId] }),
      foreignKey({
        name: 'summary_proposals_summary_fk',
        columns: [t.workspaceId, t.summaryId],
        foreignColumns: [meetingSummaries.workspaceId, meetingSummaries.id],
      }).onDelete('cascade'),
      // Must list exactly FINDINGS and PROPOSAL_STATUSES (domain/summary.ts); changing either needs a migration.
      check(
        'summary_proposals_finding_check',
        sql`${t.finding} in ('not_mentioned', 'not_shown', 'partly_shown', 'clearly_shown', 'strongly_shown')`,
      ),
      check('summary_proposals_status_check', sql`${t.status} in ('proposed', 'applied', 'declined')`),
      // Must list exactly PROPOSAL_NOTES (domain/transcript.ts); a dropped finding fills nothing.
      check(
        'summary_proposals_note_check',
        sql`${t.note} in ('led_by_interviewer', 'unclear', 'said_no') and ${t.finding} = 'not_mentioned' or ${t.note} is null`,
      ),
      // SAFETY: never Strong: a summary is the interviewer's word (AGENTS.md 1.6).
      check('summary_proposals_strength_check', sql`${t.proposedStrength} in ('claim', 'medium')`),
      // A finding about the summary cites its excerpt; one the summary does not cover has none, but for the
      // candidate's own no, quoted with no rating (AIV-P1-784).
      check(
        'summary_proposals_excerpt_check',
        sql`(${t.finding} = 'not_mentioned' and ${t.note} is distinct from 'said_no') = (${t.excerpt} is null)`,
      ),
      tenantPolicy('summary_proposals_tenant_isolation', t.workspaceId),
      parentScopePolicy('summary_proposals_job_scope', t.summaryId, meetingSummaries),
    ],
  )
  .enableRLS();

// Events written in the same transaction as the change; the relay sends them to Service Bus (AIV-P0-014).
// A job's interview rounds (AIV-P2-095), or the workspace default every job's plan starts from (`job_id` null). A job
// with no row uses the default; a workspace with no default uses BUILT_IN_PLAN. `job_id` is the jobs module's opaque id.
export const roundPlans = interviews
  .table(
    'round_plans',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      jobId: uuid('job_id'),
      rounds: jsonb().$type<RoundPlan>().notNull(),
      updatedBy: uuid('updated_by').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      // One plan per job and one default per workspace.
      unique('round_plans_job_key').on(t.workspaceId, t.jobId).nullsNotDistinct(),
      check(
        'round_plans_rounds_check',
        sql`jsonb_typeof(${t.rounds}) = 'array' and jsonb_array_length(${t.rounds}) between 1 and ${sql.raw(String(MAX_ROUNDS))}`,
      ),
      tenantPolicy('round_plans_tenant_isolation', t.workspaceId),
      jobScopePolicy('round_plans_job_scope', t.jobId),
    ],
  )
  .enableRLS();

// A guest interviewer who was put on a round before accepting their invitation (AIV-P1-486). `invitation_id` is the
// workspaces module's opaque id. The row is deleted when the guest accepts, when it becomes their own interview.
export const pendingInterviewers = interviews
  .table(
    'pending_interviewers',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      // An interview of the round when they were added; the round is found again by application and number.
      interviewId: uuid('interview_id').notNull(),
      applicationId: uuid('application_id').notNull(),
      round: integer().notNull(),
      invitationId: uuid('invitation_id').notNull(),
      addedBy: uuid('added_by').notNull(),
      addedAt: timestamp('added_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      unique('pending_interviewers_round_invitation_key').on(t.workspaceId, t.applicationId, t.round, t.invitationId),
      index('pending_interviewers_invitation_idx').on(t.workspaceId, t.invitationId),
      // The foreign key's side: deleting an interview finds its waiting guests.
      index('pending_interviewers_interview_idx').on(t.workspaceId, t.interviewId),
      foreignKey({
        name: 'pending_interviewers_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      tenantPolicy('pending_interviewers_tenant_isolation', t.workspaceId),
      parentScopePolicy('pending_interviewers_job_scope', t.interviewId, interview),
    ],
  )
  .enableRLS();

// The candidate's consent answers for an interview (AIV-P1-200), append-only: the newest one at a time is the answer
// in force. AIV-P2-099 reads `transcription`; the candidate's page that writes the rows, and its audit, are AIV-P1-200's.
export const candidateConsents = interviews
  .table(
    'candidate_consents',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      interviewId: uuid('interview_id').notNull(),
      transcription: boolean().notNull(),
      challenges: boolean().notNull(),
      extraTime: boolean('extra_time').notNull(),
      wordingVersion: text('wording_version').notNull(),
      answeredAt: timestamp('answered_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      index('candidate_consents_interview_idx').on(t.workspaceId, t.interviewId, t.answeredAt),
      foreignKey({
        name: 'candidate_consents_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      tenantPolicy('candidate_consents_tenant_isolation', t.workspaceId),
      parentScopePolicy('candidate_consents_job_scope', t.interviewId, interview),
    ],
  )
  .enableRLS();

// The candidate's interview page link (AIV-P1-199). Only the SHA-256 of the token is stored, so a database read cannot
// open it. `guidelines_*` is the candidate's tick of "I have read the guidelines": the time and the wording version
// only. Nothing here is read by assessment or ranking (architecture-test-enforced).
export const candidateLinks = interviews
  .table(
    'candidate_links',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      interviewId: uuid('interview_id').notNull(),
      // The round the link opens (AIV-P1-316): copied from the interview when issued, so the database holds one open link
      // per candidate and round whichever panellist's row carries it.
      applicationId: uuid('application_id').notNull(),
      round: integer().notNull(),
      tokenHash: text('token_hash').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      revokedAt: timestamp('revoked_at', { withTimezone: true }),
      guidelinesReadAt: timestamp('guidelines_read_at', { withTimezone: true }),
      guidelinesVersion: text('guidelines_version'),
      // When the candidate's page last asked for a task (AIV-P2-102): the page counts as open for 30 seconds after.
      seenAt: timestamp('seen_at', { withTimezone: true }),
    },
    (t) => [
      unique('candidate_links_token_hash_key').on(t.tokenHash),
      index('candidate_links_interview_idx').on(t.workspaceId, t.interviewId),
      uniqueIndex('candidate_links_one_open_per_round')
        .on(t.workspaceId, t.applicationId, t.round)
        .where(sql`${t.revokedAt} is null`),
      foreignKey({
        name: 'candidate_links_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      check('candidate_links_token_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
      check(
        'candidate_links_guidelines_check',
        sql`(${t.guidelinesReadAt} is null) = (${t.guidelinesVersion} is null)`,
      ),
      tenantPolicy('candidate_links_tenant_isolation', t.workspaceId),
      parentScopePolicy('candidate_links_job_scope', t.interviewId, interview),
      // The page's one cross-workspace read, as the time offers': aivera_public finds a link's workspace by its hash
      // (grants.sql), only the row whose hash the transaction set.
      pgPolicy('candidate_links_public_read', {
        as: 'permissive',
        for: 'select',
        using: sql`current_user = 'aivera_public' and ${t.tokenHash} = nullif(current_setting('app.candidate_link_token_hash', true), '')`,
      }),
    ],
  )
  .enableRLS();

// A call transcript kept by speaker (AIV-P2-099). The row outlives its lines: the daily purge deletes the lines past
// `purge_after` and sets `purged_at`, so the interview still reads "Transcript deleted after 30 days".
export const transcripts = interviews
  .table(
    'transcripts',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      interviewId: uuid('interview_id').notNull(),
      source: text({ enum: ['upload', 'teams'] }).notNull(),
      // The transcript's id at Microsoft (AIV-P2-100): stored once per interview, however often it is fetched.
      externalId: text('external_id'),
      createdBy: uuid('created_by').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      purgeAfter: timestamp('purge_after', { withTimezone: true }).notNull(),
      purgedAt: timestamp('purged_at', { withTimezone: true }),
    },
    (t) => [
      unique('transcripts_workspace_id_key').on(t.workspaceId, t.id),
      uniqueIndex('transcripts_external_key')
        .on(t.workspaceId, t.interviewId, t.externalId)
        .where(sql`${t.externalId} is not null`),
      index('transcripts_interview_idx').on(t.workspaceId, t.interviewId, t.createdAt),
      index('transcripts_purge_idx')
        .on(t.workspaceId, t.purgeAfter)
        .where(sql`${t.purgedAt} is null`),
      foreignKey({
        name: 'transcripts_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      check('transcripts_source_check', sql`${t.source} in ('upload', 'teams')`),
      tenantPolicy('transcripts_tenant_isolation', t.workspaceId),
      parentScopePolicy('transcripts_job_scope', t.interviewId, interview),
    ],
  )
  .enableRLS();

// One line of a transcript: the speaker's role, never their name, and the line's offsets into the call. `text` is
// candidate personal data: database only, never logged, sent in an event or copied to the audit log (AGENTS.md 1.2).
export const transcriptLines = interviews
  .table(
    'transcript_lines',
    {
      transcriptId: uuid('transcript_id').notNull(),
      sequence: integer().notNull(),
      workspaceId: uuid('workspace_id').notNull(),
      role: text({ enum: SPEAKER_ROLES }).notNull(),
      startMs: integer('start_ms').notNull(),
      endMs: integer('end_ms').notNull(),
      // Who speaks, by number in order of speaking, while nobody has said which is the candidate (AIV-P2-100); never a
      // name. Null once roles are known, and for an upload.
      speaker: integer(),
      text: text().notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.transcriptId, t.sequence] }),
      foreignKey({
        name: 'transcript_lines_transcript_fk',
        columns: [t.workspaceId, t.transcriptId],
        foreignColumns: [transcripts.workspaceId, transcripts.id],
      }).onDelete('cascade'),
      // Must list exactly SPEAKER_ROLES and match LINE_TEXT_MAX (domain/transcript.ts); changing either needs a migration.
      check('transcript_lines_role_check', sql`${t.role} in ('candidate', 'interviewer', 'other', 'unclear')`),
      check('transcript_lines_text_check', sql`char_length(${t.text}) between 1 and ${sql.raw(String(LINE_TEXT_MAX))}`),
      check('transcript_lines_offsets_check', sql`${t.startMs} >= 0 and ${t.endMs} >= ${t.startMs}`),
      tenantPolicy('transcript_lines_tenant_isolation', t.workspaceId),
      parentScopePolicy('transcript_lines_job_scope', t.transcriptId, transcripts),
    ],
  )
  .enableRLS();

// The times offered to a candidate to choose from (AIV-P1-312), one offer per interview: a new one replaces it. Only the
// SHA-256 of the link's token is stored, so a database read cannot open it. The candidate's interview page (AIV-P1-199)
// has a link and a table of its own: this link closes when the interview gets a time, that one opens then.
export const timeOffers = interviews
  .table(
    'time_offers',
    {
      // Made with the preview: it names the offer an email is about, and a repeated confirm.
      id: uuid().notNull(),
      interviewId: uuid('interview_id').primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      interviewerUserId: uuid('interviewer_user_id').notNull(),
      times: timestamp({ withTimezone: true }).array().notNull(),
      tokenHash: text('token_hash').notNull(),
      channel: text({ enum: OFFER_CHANNELS }).notNull(),
      offeredBy: uuid('offered_by').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      pickedAt: timestamp('picked_at', { withTimezone: true }),
      undeliveredAt: timestamp('undelivered_at', { withTimezone: true }),
    },
    (t) => [
      unique('time_offers_id_key').on(t.id),
      unique('time_offers_token_hash_key').on(t.tokenHash),
      // My desk lists the workspace's offers.
      index('time_offers_workspace_idx').on(t.workspaceId),
      foreignKey({
        name: 'time_offers_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      // Must match OFFER_TIMES_MAX and OFFER_CHANNELS (domain/offer.ts); changing either needs a migration.
      check('time_offers_times_check', sql`cardinality(${t.times}) between 1 and ${sql.raw(String(OFFER_TIMES_MAX))}`),
      check('time_offers_channel_check', sql`${t.channel} in ('email', 'link')`),
      check('time_offers_token_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
      tenantPolicy('time_offers_tenant_isolation', t.workspaceId),
      parentScopePolicy('time_offers_job_scope', t.interviewId, interview),
      // The pick page's one cross-workspace read, as the upload portal's: aivera_public finds a link's workspace by its
      // hash (grants.sql), only the row whose hash the transaction set, so the role can never list the links.
      pgPolicy('time_offers_public_read', {
        as: 'permissive',
        for: 'select',
        using: sql`current_user = 'aivera_public' and ${t.tokenHash} = nullif(current_setting('app.time_offer_token_hash', true), '')`,
      }),
    ],
  )
  .enableRLS();

// The workspace's library of live tasks (AIV-P2-055), filled by "Save to library" on a guide's task. A task, never a
// candidate's data. `source_job_id` is the jobs module's opaque id: a job-scoped member is shown only the tasks saved from
// jobs they are granted, so one agency client's task never reaches another client's interviewer.
export const liveTaskLibrary = interviews
  .table(
    'live_task_library',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      title: text().notNull(),
      scenario: text().notNull(),
      aiPolicy: text('ai_policy', { enum: AI_POLICIES }).notNull(),
      minutes: integer().notNull(),
      competencyName: text('competency_name').notNull(),
      sourceJobId: uuid('source_job_id').notNull(),
      createdBy: uuid('created_by').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      index('live_task_library_workspace_idx').on(t.workspaceId, t.createdAt),
      // Must match AI_POLICIES (domain/guide.ts) and TITLE_MAX, MINUTES_MIN and MINUTES_MAX (domain/liveTask.ts).
      check('live_task_library_ai_policy_check', sql`${t.aiPolicy} in ('allowed_with_disclosure', 'not_allowed')`),
      check('live_task_library_minutes_check', sql`${t.minutes} between 5 and 20`),
      check('live_task_library_title_check', sql`char_length(${t.title}) between 1 and 120`),
      check('live_task_library_scenario_check', sql`char_length(${t.scenario}) between 1 and 2000`),
      tenantPolicy('live_task_library_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// A live task revealed in an interview (AIV-P2-055): the task as the candidate saw it, the link and the answer. Only the
// SHA-256 of the link's token is stored. `answer` and `disclosure` are candidate personal data: database only, never
// logged, sent in an event or copied to the audit log (AGENTS.md 1.2). Nothing that scores or ranks reads this table:
// the interviewer rates the answer on the scorecard (AGENTS.md 1.5). A row goes with its interview.
// shortcut: candidate erasure (AIV-P3-014, #162; per-module participants, AIV-P1-406, #1225) is not built yet; these rows
// go when their interview is deleted (cascade), and the erasure participant of this module must delete them by candidate.
export const liveTaskAttempt = interviews
  .table(
    'live_task_attempt',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      interviewId: uuid('interview_id').notNull(),
      jobId: uuid('job_id').notNull(),
      competencyId: uuid('competency_id').notNull(),
      title: text().notNull(),
      scenario: text().notNull(),
      aiPolicy: text('ai_policy', { enum: AI_POLICIES }).notNull(),
      minutes: integer().notNull(),
      tokenHash: text('token_hash').notNull(),
      status: text({ enum: ATTEMPT_STATUSES }).notNull(),
      // From the injected clock (AGENTS.md 3.9).
      revealedAt: timestamp('revealed_at', { withTimezone: true }).notNull(),
      openedAt: timestamp('opened_at', { withTimezone: true }),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      closesAt: timestamp('closes_at', { withTimezone: true }).notNull(),
      extraMinutes: integer('extra_minutes').notNull().default(0),
      timeRequestedAt: timestamp('time_requested_at', { withTimezone: true }),
      answer: text().notNull().default(''),
      answerFormat: text('answer_format', { enum: ANSWER_FORMATS }).notNull().default('text'),
      disclosure: text().notNull().default(''),
      // AIV-P2-102: sent to the candidate's interview page, and a multiple-choice warm-up's options.
      sentToPage: boolean('sent_to_page').notNull().default(false),
      options: jsonb().$type<string[]>(),
      // AIV-P2-103: the candidate's own lines the task asks about, copied from the stored evidence. Personal data.
      code: jsonb().$type<OwnCode>(),
    },
    (t) => [
      unique('live_task_attempt_token_hash_key').on(t.tokenHash),
      unique('live_task_attempt_workspace_id_key').on(t.workspaceId, t.id),
      index('live_task_attempt_interview_idx').on(t.workspaceId, t.interviewId, t.revealedAt),
      foreignKey({
        name: 'live_task_attempt_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      check('live_task_attempt_token_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
      // Must match ATTEMPT_STATUSES, ANSWER_FORMATS, ANSWER_MAX and DISCLOSURE_MAX (domain/liveTask.ts).
      check('live_task_attempt_status_check', sql`${t.status} in ('revealed', 'opened', 'submitted', 'closed')`),
      check('live_task_attempt_ai_policy_check', sql`${t.aiPolicy} in ('allowed_with_disclosure', 'not_allowed')`),
      check('live_task_attempt_format_check', sql`${t.answerFormat} in ('text', 'code')`),
      check('live_task_attempt_minutes_check', sql`${t.minutes} between 5 and 20 and ${t.extraMinutes} >= 0`),
      check('live_task_attempt_answer_check', sql`char_length(${t.answer}) <= 20000`),
      check('live_task_attempt_disclosure_check', sql`char_length(${t.disclosure}) <= 1000`),
      // Must match OPTIONS_MIN and OPTIONS_MAX (domain/liveTask.ts).
      check(
        'live_task_attempt_options_check',
        sql`${t.options} is null or (jsonb_typeof(${t.options}) = 'array' and jsonb_array_length(${t.options}) between 2 and 6)`,
      ),
      // Opened before answered; an answered one was opened.
      check(
        'live_task_attempt_times_check',
        sql`(${t.status} = 'revealed') = (${t.openedAt} is null) or ${t.status} = 'closed'`,
      ),
      check('live_task_attempt_submitted_check', sql`${t.submittedAt} is null or ${t.openedAt} is not null`),
      tenantPolicy('live_task_attempt_tenant_isolation', t.workspaceId),
      jobScopePolicy('live_task_attempt_job_scope', t.jobId),
      // The task page's one cross-workspace read, as the interview page's: aivera_public finds an attempt's workspace by
      // its hash (grants.sql), only the row whose hash the transaction set.
      pgPolicy('live_task_attempt_public_read', {
        as: 'permissive',
        for: 'select',
        using: sql`current_user = 'aivera_public' and ${t.tokenHash} = nullif(current_setting('app.live_task_token_hash', true), '')`,
      }),
    ],
  )
  .enableRLS();

// The AI helper's trail on an AI-allowed live task (AIV-P2-056): every prompt and reply in order, with its tokens and
// time. Prompts and replies are candidate personal data: database only, never logged, sent in an event or copied to the
// audit log (AGENTS.md 1.2). The interviewer reads the trail; nothing that scores or ranks reads this table (architecture
// test). A row goes with its attempt.
// shortcut: candidate erasure (AIV-P3-014, #162; per-module participants, AIV-P1-406, #1225) is not built yet; these rows
// go when their attempt or interview is deleted (cascade), and the erasure participant of this module must delete them
// by candidate.
export const liveTaskPrompt = interviews
  .table(
    'live_task_prompt',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      attemptId: uuid('attempt_id').notNull(),
      sequence: integer().notNull(),
      prompt: text().notNull(),
      // Null while the turn's model call runs (the turn is reserved, so it counts against the allowance).
      reply: text(),
      inputTokens: integer('input_tokens').notNull(),
      outputTokens: integer('output_tokens').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      at: timestamp({ withTimezone: true }).notNull(),
    },
    (t) => [
      unique('live_task_prompt_sequence_key').on(t.workspaceId, t.attemptId, t.sequence),
      foreignKey({
        name: 'live_task_prompt_attempt_fk',
        columns: [t.workspaceId, t.attemptId],
        foreignColumns: [liveTaskAttempt.workspaceId, liveTaskAttempt.id],
      }).onDelete('cascade'),
      // Must match ASSIST_CAPS (domain/liveTask.ts). A dropped turn's number is not reused, so the sequence may pass 20.
      check('live_task_prompt_sequence_check', sql`${t.sequence} >= 1`),
      check('live_task_prompt_prompt_check', sql`char_length(${t.prompt}) between 1 and 2000`),
      check('live_task_prompt_tokens_check', sql`${t.inputTokens} >= 0 and ${t.outputTokens} >= 0`),
      tenantPolicy('live_task_prompt_tenant_isolation', t.workspaceId),
      parentScopePolicy('live_task_prompt_job_scope', t.attemptId, liveTaskAttempt),
    ],
  )
  .enableRLS();

// Where the fetch of an interview's Teams transcript stands (AIV-P2-100): one word per interview, for the scorecard.
export const teamsFetches = interviews
  .table(
    'teams_fetches',
    {
      workspaceId: uuid('workspace_id').notNull(),
      interviewId: uuid('interview_id').notNull(),
      status: text({ enum: FETCH_STATUSES }).notNull(),
      // From the injected clock (AGENTS.md 3.9).
      at: timestamp({ withTimezone: true }).notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.interviewId] }),
      foreignKey({
        name: 'teams_fetches_interview_fk',
        columns: [t.workspaceId, t.interviewId],
        foreignColumns: [interview.workspaceId, interview.id],
      }).onDelete('cascade'),
      // Must list exactly FETCH_STATUSES (domain/teamsTranscript.ts); changing it needs a migration.
      check(
        'teams_fetches_status_check',
        sql`${t.status} in ('waiting', 'received', 'no_consent', 'not_allowed', 'no_transcript', 'access_removed', 'not_shared', 'expired', 'too_long', 'failed')`,
      ),
      tenantPolicy('teams_fetches_tenant_isolation', t.workspaceId),
      parentScopePolicy('teams_fetches_job_scope', t.interviewId, interview),
    ],
  )
  .enableRLS();

// A member's own Microsoft Teams connection in one workspace (AIV-P1-198, ADR-020). The refresh token is sealed
// (teamsVault.ts); the tenant and object ids are opaque. The Microsoft account's name and email are never stored.
export const teamsConnections = interviews
  .table(
    'teams_connections',
    {
      workspaceId: uuid('workspace_id').notNull(),
      userId: uuid('user_id').notNull(),
      tenantId: uuid('tenant_id').notNull(),
      objectId: uuid('object_id').notNull(),
      organisation: text(),
      sealedRefreshToken: text('sealed_refresh_token').notNull(),
      // From the injected clock (AGENTS.md 3.9).
      connectedAt: timestamp('connected_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.userId] }),
      tenantPolicy('teams_connections_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

export const outbox = outboxTable(interviews);

// Handled message ids of the summary analysis consumer (AIV-P0-015).
export const inbox = inboxTable(interviews);
