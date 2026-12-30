import { tenantPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import { bigint, check, index, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { ACTIONS, ACTOR_TYPES, PLATFORM_ACTIONS, type Values } from '../domain/entry.ts';

export const audit = pgSchema('audit');

// Append-only: aivera_app has INSERT and SELECT only, and a trigger refuses UPDATE, DELETE and TRUNCATE for every
// role (migration 0001_append_only, module README).
export const entry = audit
  .table(
    'entry',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      // From the injected clock, not the database's now() (AGENTS.md 3.9).
      occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
      actorType: text('actor_type', { enum: ACTOR_TYPES }).notNull(),
      actorId: uuid('actor_id'),
      action: text({ enum: ACTIONS }).notNull(),
      subjectType: text('subject_type').notNull(),
      subjectId: uuid('subject_id').notNull(),
      note: text(),
      // A note about a person lives in audit.note (ADR-025), which erasure deletes; no foreign key, so it can go.
      noteId: uuid('note_id'),
      before: jsonb().$type<Values>(),
      after: jsonb().$type<Values>(),
      correlationId: uuid('correlation_id'),
      // Insertion order, the tiebreak for entries from one clock reading (AIV-P0-925); listFor orders by it.
      seq: bigint({ mode: 'number' }).generatedAlwaysAsIdentity().notNull(),
    },
    (t) => [
      index('entry_subject_idx').on(t.workspaceId, t.subjectType, t.subjectId, t.occurredAt, t.seq),
      // Must list exactly ACTOR_TYPES and ACTIONS (domain/entry.ts); changing either needs a new migration.
      check('entry_actor_type_check', sql`${t.actorType} in ('user', 'system', 'candidate', 'client', 'operator')`),
      check('entry_actor_id_check', sql`${t.actorType} = 'system' or ${t.actorId} is not null`),
      check(
        'entry_action_check',
        sql`${t.action} in ('rubric.approved', 'rubric.submitted', 'rubric.saved', 'rubric.returned', 'score.changed', 'candidate.merged', 'decision.recorded', 'assistant.confirmed', 'member.role_changed', 'workspace.created', 'workspace.type_changed', 'client.added', 'client.renamed', 'client.archived', 'job_access.granted', 'job_access.revoked', 'job.created', 'member.added', 'workspace.purged', 'job.published', 'job.unpublished', 'ai_budget.changed', 'workspace.suspended', 'workspace.reactivated', 'workspace.approved', 'workspace.rejected', 'workspace.settings_changed', 'member.invited', 'invitation.revoked', 'invitation.accepted', 'member.removed', 'job.stage_changed', 'github_login.proven', 'reference.recorded', 'evidence.flag_resolved', 'evidence_request.created', 'evidence_request.sent', 'evidence_request.closed', 'evidence_request.edited', 'evidence.contradiction_resolved', 'candidate.renamed', 'candidate.email_corrected', 'job.hiring_owner_changed', 'evidence.level_changed', 'candidate.unmerged', 'intake.batch_confirmed', 'file.link_issued', 'file.discarded', 'application.stage_changed', 'application.released', 'match.started', 'application.facts.updated', 'pack.created', 'pack.member_added', 'evidence.retried', 'pack.note.updated', 'pack.member.facts.updated', 'interview.meeting_link_set', 'interview.meeting_link_removed', 'evidence_request.link_reissued', 'invitation.link_reissued', 'job.closed', 'job.reopened', 'job.details_updated', 'candidate_note.added', 'candidate_note.deleted', 'ai_feedback.recorded', 'evidence_request.reminded', 'evidence_request.quiet', 'evidence_request.submission_deleted', 'interview.transcript_purged', 'interview.guide_generated', 'interview.invitation_sent', 'candidate.deletion_requested', 'privacy.sent_to_workspace', 'privacy.completed', 'privacy.closed', 'pack.shared', 'pack.share_opened', 'pack.share_revoked', 'pack.client_responded', 'application.received', 'hire.recorded', 'insights.baseline_changed', 'evidence_request.resent', 'connector.grant_revoked', 'workspace.connector_enabled', 'workspace.connector_disabled', 'workspace.switched', 'connector.tool_called', 'pack.share_undone', 'pack.share_reminded', 'interview.interviewer_added', 'interview.interviewer_withdrawn', 'audit_trail.exported', 'pack.results_emailed', 'pack.exported', 'interview.rescheduled', 'interview.times_offered', 'interview.times_withdrawn', 'interview.time_picked', 'interview.guidelines_read', 'interview.consent_recorded', 'interview.invitation_link_created', 'candidate.archived', 'candidate.restored', 'connector.grant_created', 'candidate_accounts.application_linked', 'ranking.exported', 'member.display_name_changed', 'calibration.view_recorded', 'calibration.change_proposed', 'calibration.change_kept', 'candidate.emailed', 'candidate.email_copied', 'candidate.email_cancelled', 'job.application_dates_changed', 'listing.moderated', 'moderation.appealed', 'moderation.appeal_decided', 'evidence.link_added', 'interview.scheduled', 'pack.link_reissued', 'candidate.erasure_approved', 'candidate.erased', 'candidate.erasure_completed', 'candidate.erasure_rerun', 'library.definition_created', 'library.definition_edited', 'library.definition_deleted', 'library.template_created', 'library.template_edited', 'library.template_deleted', 'library.policy_changed', 'rubric.skills_upgraded', 'job.hidden', 'job.shown', 'job.source_file_attached', 'application.invite_sent', 'application.invite_link_created', 'application.invite_accepted', 'application.invite_declined', 'cv.reread', 'credential.recorded', 'work_sample.reviewed', 'api_key.created', 'api_key.revoked', 'subscription.created', 'intake.channel_enabled', 'intake.channel_disabled', 'intake.arrival_filed', 'intake.arrival_dismissed', 'intake.waiting_added', 'workspace.plan_changed', 'workspace.trial_extended', 'subscription.ended', 'subscription.deleted', 'subscription.restored', 'subscription.end_cancelled', 'teams.connected', 'teams.disconnected', 'intake.outlook_connected', 'intake.outlook_disconnected', 'workspace.teams_transcripts_allowed', 'support.request_created', 'support.replied', 'support.message_removed', 'support.request_closed', 'support.request_reopened', 'support.request_rated', 'support.team_replied', 'support.note_added', 'support.request_solved', 'support.request_assigned', 'support.request_purged', 'support.request_viewed', 'support.answer_saved', 'support.answer_removed', 'support.problem_followed', 'support.request_grouped', 'support.problem_opened', 'support.problem_fixed', 'support_access.requested', 'support_access.approved', 'support_access.refused', 'support_access.ended', 'support_access.withdrawn', 'support_access.lapsed', 'support_access.expired', 'support_access.read', 'owner.hand_over_asked', 'owner.hand_over_ended', 'owner.handed_over', 'owner.hand_over_undone', 'group.created', 'group.renamed', 'group.deleted', 'group.leader_set', 'group.member_added', 'group.member_removed', 'group.target_added', 'group.target_removed', 'job_access.choice_set', 'member.signed_out', 'member.paused', 'member.resumed', 'interview.handed_over', 'evidence_request.handed_over', 'support.request_handed_over', 'join.turned_on', 'join.turned_off', 'join_request.asked', 'join_request.accepted', 'join_request.declined', 'join_request.ended', 'candidate.deletion_request_marked', 'outbox.event_requeued', 'workspace.created_by_operator', 'member.sign_in_help_sent', 'invitation.address_changed', 'owner.change_waiting', 'owner.change_stopped', 'owner.change_cancelled', 'owner.changed')`,
      ),
      // NOT VALID in the database (old rows stay), which Drizzle cannot express: a migration that touches this check must
      // re-add it NOT VALID by hand.
      check(
        'entry_note_check',
        sql`${t.action} not in ('score.changed', 'decision.recorded', 'ai_budget.changed', 'evidence.contradiction_resolved', 'evidence.level_changed', 'application.stage_changed', 'job.closed', 'job.reopened', 'hire.recorded', 'workspace.connector_enabled', 'workspace.connector_disabled', 'rubric.approved') or coalesce(btrim(${t.note}), '') <> '' or ${t.noteId} is not null`,
      ),
      tenantPolicy('entry_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// The text of an entry's note about a person (ADR-025): deletable, unlike audit.entry, so erasing the person
// (AIV-P1-406) removes it while the entry keeps actor, time, action and opaque ids. aivera_app may insert, read and
// delete, never update (migration 0083_note); not append-only, so the append-only test leaves it out by name.
export const note = audit
  .table(
    'note',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      personId: uuid('person_id').notNull(),
      text: text().notNull(),
    },
    (t) => [
      index('note_person_idx').on(t.workspaceId, t.personId),
      tenantPolicy('note_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// The platform audit log (ADR-012): what Credalent operators did, outside any workspace, so no workspace id and no tenant
// policy. aivera_app may only INSERT (no SELECT, UPDATE, DELETE or TRUNCATE) and the same append-only triggers as
// audit.entry hold for every role (migration 0010_platform_entry_append_only).
export const platformEntry = audit.table(
  'platform_entry',
  {
    id: uuid().primaryKey(),
    // From the injected clock (AGENTS.md 3.9).
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    // The operator's identity user id (opaque, ADR-009); the nil UUID where a verified Stripe event made the change.
    actorId: uuid('actor_id').notNull(),
    action: text({ enum: PLATFORM_ACTIONS }).notNull(),
    subjectType: text('subject_type'),
    subjectId: uuid('subject_id'),
    note: text(),
    before: jsonb().$type<Values>(),
    after: jsonb().$type<Values>(),
  },
  (t) => [
    // Must list exactly PLATFORM_ACTIONS (domain/entry.ts); changing it needs a new migration.
    check(
      'platform_entry_action_check',
      sql`${t.action} in ('ops.console_opened', 'ops.workspace_viewed', 'ai_budget.changed', 'workspace.suspended', 'workspace.reactivated', 'workspace.approved', 'workspace.rejected', 'workspace.plan_changed', 'workspace.trial_extended', 'workspace.created_by_operator', 'subscription.ended', 'subscription.deleted', 'subscription.restored', 'subscription.end_cancelled', 'plan.deleted', 'plan.restored', 'ops.approval_mode_changed', 'ops.alert_lines_changed', 'catalogue.draft_opened', 'catalogue.entry_added', 'catalogue.entry_edited', 'catalogue.entry_retired', 'catalogue.entry_removed', 'catalogue.draft_discarded', 'catalogue.eval_requested', 'catalogue.published', 'listing.moderated', 'moderation.appealed', 'moderation.appeal_decided', 'feature.added', 'feature.edited', 'plan.created', 'plan.put_on_sale', 'plan.edited', 'plan.default_set', 'plan.default_cleared', 'vat.country_added', 'vat.rate_added', 'vat.country_retired', 'subscription.created', 'subscription.complimentary_granted', 'subscription.plus_changed', 'skill_proposal.approved', 'skill_proposal.merged', 'skill_proposal.rejected', 'support.request_created', 'support.team_replied', 'support.note_added', 'support.request_solved', 'support.request_assigned', 'support.request_viewed', 'support.answer_saved', 'support.answer_removed', 'support.request_grouped', 'support.problem_opened', 'support.problem_fixed', 'operator.added', 'operator.changed', 'operator.removed', 'support_access.requested', 'support_access.approved', 'support_access.refused', 'support_access.ended', 'support_access.withdrawn', 'support_access.lapsed', 'support_access.expired', 'support_access.read', 'news.created', 'news.changed', 'news.ended', 'notification_rule.changed', 'approval.asked', 'approval.agreed', 'approval.refused', 'approval.withdrawn', 'business.month_saved', 'business.decision_day_set', 'operator.invited', 'operator.invitation_resent', 'operator.invitation_withdrawn', 'operator.invitation_accepted', 'operator.signed_out', 'role_request.handled', 'role_request.declined', 'role_request.expired', 'model_change.added', 'model_change.corrected', 'invoice.drafted', 'invoice.saved', 'invoice.sent', 'invoice.send_undone', 'invoice.reminded', 'invoice.paid', 'invoice.credited', 'finance.settings_changed', 'billing_details.changed', 'candidate.deletion_request_marked', 'candidate.erasure_approved', 'candidate.erasure_rerun', 'privacy.correct_requested', 'privacy.identity_verified', 'privacy.sent_to_workspace', 'privacy.completed', 'privacy.closed', 'outbox.event_requeued', 'ops.workspace_people_viewed', 'member.sign_in_help_sent', 'invitation.link_reissued', 'invitation.address_changed', 'owner.change_waiting', 'owner.change_stopped', 'owner.change_cancelled', 'owner.changed')`,
    ),
    check('platform_entry_note_check', sql`${t.action} <> 'ai_budget.changed' or coalesce(btrim(${t.note}), '') <> ''`),
    check('platform_entry_subject_check', sql`(${t.subjectType} is null) = (${t.subjectId} is null)`),
  ],
);
