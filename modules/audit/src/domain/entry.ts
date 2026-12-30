// An audit entry: who did what to which record, when and why (AGENTS.md 1.5, 3.6). Entries are never changed.
import { z } from 'zod';

/** Adding an action also needs a migration for the `entry_action_check` constraint (infrastructure/schema.ts). */
export const ACTIONS = [
  'rubric.approved',
  'rubric.submitted',
  'rubric.saved',
  'rubric.returned',
  'score.changed',
  'candidate.merged',
  'decision.recorded',
  'assistant.confirmed',
  'member.role_changed',
  'workspace.created',
  'workspace.type_changed',
  'client.added',
  'client.renamed',
  'client.archived',
  'job_access.granted',
  'job_access.revoked',
  'job.created',
  'member.added',
  'workspace.purged',
  'job.published',
  'job.unpublished',
  'ai_budget.changed',
  'workspace.suspended',
  'workspace.reactivated',
  'workspace.approved',
  'workspace.rejected',
  'workspace.settings_changed',
  'member.invited',
  'invitation.revoked',
  'invitation.accepted',
  'member.removed',
  'job.stage_changed',
  'github_login.proven',
  'reference.recorded',
  'evidence.flag_resolved',
  'evidence_request.created',
  'evidence_request.sent',
  'evidence_request.closed',
  'evidence_request.edited',
  'evidence.contradiction_resolved',
  'candidate.renamed',
  // AIV-P1-497: a person corrected the address a candidate is emailed at; the note never holds an address.
  'candidate.email_corrected',
  'job.hiring_owner_changed',
  'evidence.level_changed',
  'candidate.unmerged',
  'intake.batch_confirmed',
  'file.link_issued',
  // AIV-P1-530: a member's CV upload that was closed without being added to a job was deleted.
  'file.discarded',
  'application.stage_changed',
  // AIV-P2-160: a person picked a held application, so its links are read and it is mapped and scored.
  'application.released',
  // AIV-P2-021: a person started checking their eligible candidates against a job.
  'match.started',
  // AIV-P2-163: an application's practical facts were set; the changed fields' names, never values.
  'application.facts.updated',
  'pack.created',
  'pack.member_added',
  // AIV-P1-165: a person asked for a failed CV read or evidence mapping to run again.
  'evidence.retried',
  // AIV-P1-174: the recruiter's pack note and what they know about a member; the changed fields' names, never values.
  'pack.note.updated',
  'pack.member.facts.updated',
  // AIV-P1-197: an interview's meeting link was set, changed or removed; the tool's name, never the link.
  'interview.meeting_link_set',
  'interview.meeting_link_removed',
  // AIV-P1-204: a link request's portal link was replaced; the old one opens nothing. Never the token.
  'evidence_request.link_reissued',
  // AIV-P1-205: an invitation's link was replaced; the old one opens nothing. Never the token or the email.
  'invitation.link_reissued',
  'invitation.address_changed',
  // AIV-P1-206: a job closed or reopened, with the stages before and after; the reason is the note.
  'job.closed',
  'job.reopened',
  // AIV-P1-207: a job's title, description or location corrected; the changed fields' names, never their text.
  'job.details_updated',
  // AIV-P1-208: a team note on a candidate for a job was added or deleted; the note id and job id, never the text.
  'candidate_note.added',
  'candidate_note.deleted',
  // AIV-P1-126: a person's verdict on an AI output; the feedback id, subject kind and id, verdict and reason code.
  'ai_feedback.recorded',
  // AIV-P1-040: the system sent an automatic reminder (its count, whether an email was queued), or flagged it quiet.
  'evidence_request.reminded',
  'evidence_request.quiet',
  // AIV-P1-042: the candidate asked, through the portal link, for what they sent to be deleted; counts, never contents.
  'evidence_request.submission_deleted',
  // AIV-P2-099: the daily purge deleted a transcript's lines past retention; the transcript id and line count, never text.
  'interview.transcript_purged',
  // AIV-P2-003: the system stored an interview's guide; the round and the number of gaps, never a question.
  'interview.guide_generated',
  // AIV-P2-090: a recruiter sent the candidate's interview invitation for the slot; the interview id only.
  'interview.invitation_sent',
  // AIV-P2-090: the candidate asked, through the signed delete-data link in an email, for their data to be deleted.
  'candidate.deletion_requested',
  // AIV-P5-061: a candidate's correction request reached this workspace, or its admin marked it done (note: what they did,
  // which can name the person, so it is kept in audit.note).
  'privacy.sent_to_workspace',
  'privacy.completed',
  'privacy.closed',
  // AIV-P2-013: a pack shared with a client by link, the link opened by the client, or revoked; never the token.
  // AIV-P2-014: the client sent their choices through the link. One migration for the batch (AIV-P2-013 to 015).
  'pack.shared',
  'pack.share_opened',
  'pack.share_revoked',
  'pack.client_responded',
  // AIV-P3-008: an application arrived from the candidate site's apply form, as the candidate (their record's id in this
  // workspace, never an account id); the job id and the source, never a name, link or file.
  'application.received',
  // AIV-P2-032: the hiring owner recorded a hire; the pack and job ids, the reason is the note.
  'hire.recorded',
  // AIV-P2-025: a workspace entered its own baseline for a metric; the metric key and the value, never the source text.
  'insights.baseline_changed',
  // AIV-P1-170: a person sent an evidence request again after its email was not delivered; ids and statuses only.
  'evidence_request.resent',
  // AIV-P1-225: a person's ChatGPT or Claude connection (an OAuth grant) was revoked; the grant id, the reason
  // (membership_ended) is the note.
  'connector.grant_revoked',
  // AIV-P1-227: a workspace admin turned ChatGPT and Claude (the MCP connector, ADR-021 point 2) on or off; the reason
  // is the note.
  'workspace.connector_enabled',
  'workspace.connector_disabled',
  // AIV-P1-245: a member made another of their workspaces the active one; where from (`via`: app or connector), no name.
  'workspace.switched',
  // AIV-P1-233: ChatGPT or Claude called a tool that returned candidate data, or confirmed a write made later (AIV-P1-232:
  // CVs attached in the chat) (ADR-021 point 5); the tool, the client and opaque ids or counts, never what it returned.
  'connector.tool_called',
  // AIV-P1-268: a recruiter took a shortlist back within its "Undo send" window (each link revoked, its email cancelled),
  // or the worker sent a link's one automatic reminder after its answer-by date; the pack, job and share ids only.
  'pack.share_undone',
  'pack.share_reminded',
  // AIV-P1-281: an interviewer added to a round's panel or marked not taking part; the interview and the interviewer's
  // user id (opaque), with the reason.
  'interview.interviewer_added',
  'interview.interviewer_withdrawn',
  // AIV-P2-133: a member downloaded a job's audit trail as CSV; the number of entries in the file, never their text.
  'audit_trail.exported',
  // AIV-P1-306: a recruiter emailed a decided pack's results (one entry per recipient, their name as the note), or copied
  // the report out as text where email is off; the job, send and message ids and the format, never an address or the text.
  'pack.results_emailed',
  'pack.exported',
  // AIV-P1-310: a recruiter moved a booked interview that had not started; its old and new time (UTC), nothing personal.
  'interview.rescheduled',
  // AIV-P1-312: a recruiter offered a candidate times to choose from (the times, the channel and the link's end, never
  // the link), and the candidate chose one by that signed link (the time).
  'interview.times_offered',
  // AIV-P1-784: the offer was taken back before a time was chosen (the times), so its link opens nothing.
  'interview.times_withdrawn',
  'interview.time_picked',
  // AIV-P1-199: the candidate ticked "I have read the guidelines" on their interview page, by the signed link: the
  // wording version only, never a name or the link.
  'interview.guidelines_read',
  'interview.consent_recorded',
  // AIV-P1-307: a recruiter created the candidate's interview page link where Credalent sends no email, and copied it
  // to send it themselves; whether it replaced an open one. Never the token, the link or the text.
  'interview.invitation_link_created',
  // AIV-P2-140: a member put a candidate aside from the working lists, or brought them back, with their reason as the
  // note; a restore on a new application is the system's, noted "New application received". Never a name.
  'candidate.archived',
  'candidate.restored',
  // AIV-P1-417: a member allowed ChatGPT or Claude on this workspace at the consent page: the grant id, the client's
  // name and the scope (read, or prepare changes they confirm). Never a token or a code.
  'connector.grant_created',
  // AIV-P1-409: a candidate account was linked to the person whose evidence request it answered, by a verified email on
  // file ("email-match") or the code emailed there ("code"). The link's id and the method, never the account id, an
  // email or a name (ADR-009); in no recruiter view or export.
  'candidate_accounts.application_linked',
  // AIV-P1-209: a member downloaded a job's ranking as CSV; the number of rows in the file, never a name or a score.
  'ranking.exported',
  // AIV-P1-382: a person changed their own display name on Your account; the member's user id only, never the name.
  'member.display_name_changed',
  // AIV-P2-070: a person's view of a candidate in Calibrate (agree, higher or lower); the calibration and job ids, the
  // view and its origin (the person's, or an AI draft they confirmed), never the reason, which stays in assessment.calibration_view.
  'calibration.view_recorded',
  // AIV-P2-072: a person proposed the suggested rubric change as a draft version, sent for approval: the calibration as
  // subject, the job, the draft version's id and number, the version it would replace, the cited views as
  // "candidateId/userId" ids and how many of them an AI drafted. Never a reason, which stays in assessment.calibration_view.
  'calibration.change_proposed',
  // AIV-P2-072: a person kept the approved rubric version instead: the calibration as subject, the job and that version.
  'calibration.change_kept',
  // AIV-P2-073, AIV-P2-074: a recruiter sent a candidate a decision email or their own message (one entry per person:
  // the template, job and message ids), or copied a decision email's text to send it themselves where email is off (the
  // template and job). Never the subject, the text or an address.
  'candidate.emailed',
  'candidate.email_copied',
  // AIV-P2-075: a recruiter cancelled an email to a candidate before it went (a scheduled send); the message and job
  // ids and the template, never the subject, the text or an address.
  'candidate.email_cancelled',
  // AIV-P3-017: a recruiter set when public applications open and close on a job: the job, and the two days (or null)
  // before and after.
  'job.application_dates_changed',
  // AIV-P5-026: an operator decided a flagged job listing in moderation (no_problem, fix_asked or removed), with whether
  // it stays published; the reason shown to the owner is the note. Never the message or the listing's text.
  'listing.moderated',
  // AIV-P5-062: an owner appealed a moderation decision, and an operator decided the appeal (accepted or kept) with the
  // reason as the note. Never the owner's explanation.
  'moderation.appealed',
  'moderation.appeal_decided',
  // AIV-P1-469: a member added a work link to a candidate's application: the application, job and source ids and where
  // the member says the link came from (candidate or found). Never the link itself.
  'evidence.link_added',
  // AIV-P1-476: a recruiter gave an interview its time and interviewer; the job, candidate and interviewer ids and the
  // time (UTC), the round's name as the note. Never the meeting link.
  'interview.scheduled',
  // AIV-P1-477: a recruiter replaced a client link; the old one opens nothing. The pack, job and share ids, never the token.
  'pack.link_reissued',
  // AIV-P1-406: a person approved a candidate's deletion request (the request id), and one erasure participant erased
  // what its module held about them (the request id, the participant and how many rows went). Never a name.
  'candidate.erasure_approved',
  'candidate.erased',
  // AIV-P3-014: every participant has erased the person; the request id only.
  'candidate.erasure_completed',
  // AIV-P5-085: an operator ran a stuck erasure again; the request id only.
  'candidate.erasure_rerun',
  // AIV-P1-559: a workspace's own definitions, role templates and evidence policy; ids and enum values only.
  'library.definition_created',
  'library.definition_edited',
  'library.definition_deleted',
  'library.template_created',
  'library.template_edited',
  'library.template_deleted',
  'library.policy_changed',
  'rubric.skills_upgraded',
  // AIV-P1-668: a recruiter hides a job from the candidate site, or shows it again.
  'job.hidden',
  'job.shown',
  // AIV-P1-670: the PDF or Word file a new job's description was read from is kept with the job.
  'job.source_file_attached',
  // AIV-P2-023: an invitation to another job, sent or copied, and the person's answer. Each carries `after.jobId`.
  'application.invite_sent',
  'application.invite_link_created',
  'application.invite_accepted',
  'application.invite_declined',
  'cv.reread',
  // AIV-P1-561: a person recorded an assessment's or certificate's details, and AIV-P2-114 reviewed a work sample.
  'credential.recorded',
  'work_sample.reviewed',
  // AIV-P2-171: a workspace admin created or revoked a workspace API key; the subject is the key's opaque id.
  'api_key.created',
  'api_key.revoked',
  // AIV-P5-041: an operator started the workspace's subscription, with its add-ons and overrides (ADR-023 point 8); the
  // subscription is the subject and the reason is the note.
  'subscription.created',
  // AIV-P2-167: a channel was turned on for a job (with its standing confirmation) or off; the subject is the job.
  'intake.channel_enabled',
  'intake.channel_disabled',
  // AIV-P2-167: Credalent filed an arrival under that confirmation, with nobody at the screen.
  'intake.arrival_filed',
  // AIV-P2-168, AIV-P2-170: a person took an item off the Needs review list, or added the waiting CVs.
  'intake.arrival_dismissed',
  'intake.waiting_added',
  // AIV-P5-057: an operator changed the workspace's plan or seats, or extended its trial; the reason is the note.
  'workspace.plan_changed',
  'workspace.trial_extended',
  // AIV-P5-056: an operator created the workspace for a customer; the invitation by id, never its address.
  'workspace.created_by_operator',
  // AIV-P5-079: an operator ended the workspace's subscription from a day; the reason is the note.
  'subscription.ended',
  // AIV-P2-240: a subscription made by mistake soft-deleted or brought back, and a planned end taken back.
  'subscription.deleted',
  'subscription.restored',
  'subscription.end_cancelled',
  // AIV-P1-198: a member connected their own Microsoft Teams, or it ended: they disconnected it, Microsoft ended the
  // access ("access ended"), they left the workspace ("membership_ended") or their new role schedules no interview
  // ("role_changed"), the note. Never a token or an account.
  'teams.connected',
  'teams.disconnected',
  // AIV-P2-173: a member connected their own Outlook for reading mail, or it ended: they disconnected it, they left the
  // workspace ("membership_ended") or their new role adds no CVs ("role_changed"), the note. Never a token or an address.
  'intake.outlook_connected',
  'intake.outlook_disconnected',
  // AIV-P2-100: an admin allowed Teams transcripts for the workspace; the Microsoft tenant's opaque id.
  'workspace.teams_transcripts_allowed',
  // AIV-P2-184: support requests. Ids and enums only, never a title or a message. A member writes the first six; an
  // operator writes request_created (for a customer), team_replied, note_added, request_solved and request_assigned in
  // both logs; the worker writes request_purged when a request closed for 24 months is deleted.
  'support.request_created',
  'support.replied',
  'support.message_removed',
  'support.request_closed',
  'support.request_reopened',
  'support.request_rated',
  'support.team_replied',
  'support.note_added',
  'support.request_solved',
  'support.request_assigned',
  'support.request_purged',
  // An operator read a request's text (both logs).
  'support.request_viewed',
  // AIV-P2-188: the team's saved answers, platform log only.
  'support.answer_saved',
  'support.answer_removed',
  // AIV-P2-189: known problems. A member writes problem_followed; an operator writes request_grouped (both logs) and
  // problem_opened and problem_fixed (platform log only). Ids only.
  'support.problem_followed',
  'support.request_grouped',
  'support.problem_opened',
  'support.problem_fixed',
  // AIV-P5-060 (ADR-030): support access. An operator asks and may take it back, an admin answers or ends it
  // (`ended` is the admin's, `withdrawn` the operator's), and the
  // clock lapses a request or ends a grant; the subject is the workspace and the operator's reason is the note.
  'support_access.requested',
  'support_access.approved',
  'support_access.refused',
  'support_access.ended',
  'support_access.withdrawn',
  'support_access.lapsed',
  'support_access.expired',
  // AIV-P5-083: an operator opened a part of the setup under an approved grant; the section's name.
  'support_access.read',
  // AIV-P2-206: handing the workspace over to an admin (ADR-029 point 10). User ids and roles only.
  'owner.hand_over_asked',
  'owner.hand_over_ended',
  'owner.handed_over',
  'owner.hand_over_undone',
  // AIV-P2-205: an operator replaces an owner who has left (ADR-029 points 6 and 10). User ids and roles only; the
  // operators' reason is the note of `owner.change_waiting`.
  'owner.change_waiting',
  'owner.change_stopped',
  'owner.change_cancelled',
  'owner.changed',
  // AIV-P2-214: groups of people, clients and jobs (ADR-029 point 11). The group is the subject; user, client and job
  // ids only, never a name.
  'group.created',
  'group.renamed',
  'group.deleted',
  'group.leader_set',
  'group.member_added',
  'group.member_removed',
  'group.target_added',
  'group.target_removed',
  // AIV-P2-215: an admin's choice for one recruiter on one job; the member is the subject, the job id and choice.
  'job_access.choice_set',
  // AIV-P2-212: "Sign out everywhere" for a member; pausing and resuming one, allowed here a release before anything
  // writes them (ADR-029), so the release that does finds readers that know them.
  'member.signed_out',
  'member.paused',
  'member.resumed',
  // AIV-P2-213: a leaving person's open work given to someone else: both user ids, the job and candidate ids.
  'interview.handed_over',
  'evidence_request.handed_over',
  'support.request_handed_over',
  // AIV-P2-218: colleagues may ask to join, and each request's steps. User ids and a role only, never the domain.
  'join.turned_on',
  'join.turned_off',
  'join_request.asked',
  'join_request.accepted',
  'join_request.declined',
  'join_request.ended',
  // AIV-P1-404: an operator set where a candidate's deletion request stands (no note: the reason is in the workspace's
  // log only, where erasure removes it), or sent a parked event again (the parked reason code as note).
  'candidate.deletion_request_marked',
  'outbox.event_requeued',
  // AIV-P2-204: an operator emailed a member the way to sign in; the member's user id only, never the address.
  'member.sign_in_help_sent',
] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * What a job's exported audit trail holds (AIV-P2-133): every approval, score change, decision, hire and stage change.
 * Closing and reopening a job are stage changes audited under their own names (AIV-P1-206), so they are in it too.
 * Every ChatGPT or Claude tool call that returned candidate data, and every preview and confirmed write it made, is in it
 * too (`connector.tool_called`, ADR-021 point 5); each carries the job as its subject or in `after.jobId`.
 * AIV-P1-476: also every request, pack change, share, invitation and interview booking on the job; each of those
 * entries carries the job's id in `after.jobId`, which is how the trail finds it.
 * shortcut: requests and interview entries written before AIV-P1-476 carry no job id, so the trail leaves them out; the
 * log is append-only, so they are not backfilled. The pilot tenant starts empty; add a job id column if history matters.
 */
export const JOB_TRAIL_ACTIONS = [
  'rubric.approved',
  'score.changed',
  'decision.recorded',
  'hire.recorded',
  'application.stage_changed',
  'job.stage_changed',
  'job.closed',
  'job.reopened',
  'evidence_request.sent',
  'evidence_request.closed',
  'pack.member_added',
  'pack.shared',
  'pack.share_revoked',
  'pack.share_undone',
  'pack.link_reissued',
  'member.invited',
  'interview.scheduled',
  'interview.rescheduled',
  'interview.interviewer_added',
  'application.invite_sent',
  'application.invite_link_created',
  'application.invite_accepted',
  'application.invite_declined',
  'connector.tool_called',
] as const satisfies readonly Action[];
export type JobTrailAction = (typeof JOB_TRAIL_ACTIONS)[number];

/**
 * What a Credalent operator did, recorded in the platform audit log with no workspace (ADR-012). Adding one also needs a
 * migration for the `platform_entry_action_check` constraint (infrastructure/schema.ts).
 */
export const PLATFORM_ACTIONS = [
  'ops.console_opened',
  'ops.workspace_viewed',
  'ai_budget.changed',
  'workspace.suspended',
  'workspace.reactivated',
  'workspace.approved',
  'workspace.rejected',
  // AIV-P5-057: a change of plan or seats, or a trial extension, by the workspace's id.
  'workspace.plan_changed',
  'workspace.trial_extended',
  'workspace.created_by_operator',
  // AIV-P5-079: the end of a workspace's subscription, by the workspace's id.
  'subscription.ended',
  // AIV-P2-240: soft delete and restore of a subscription (by the workspace's id), and of a plan (by its id).
  'subscription.deleted',
  'subscription.restored',
  'subscription.end_cancelled',
  'plan.deleted',
  'plan.restored',
  'ops.approval_mode_changed',
  // AIV-P5-024: an operator changed a scoring quality alert line (the lines before and after, and why).
  'ops.alert_lines_changed',
  // The catalogue editor (ADR-013 point 14), by the version id.
  'catalogue.draft_opened',
  'catalogue.entry_added',
  'catalogue.entry_edited',
  'catalogue.entry_retired',
  'catalogue.entry_removed',
  'catalogue.draft_discarded',
  'catalogue.eval_requested',
  'catalogue.published',
  // AIV-P5-026: a moderation decision on a job listing, by the job id.
  'listing.moderated',
  // AIV-P5-062: an owner appealed a moderation decision, and an operator decided the appeal (accepted or kept) with the
  // reason as the note. Never the owner's explanation.
  'moderation.appealed',
  'moderation.appeal_decided',
  // AIV-P5-039: an operator added or edited a feature of the feature master, by its key.
  'feature.added',
  'feature.edited',
  // AIV-P5-027: an operator saved a plan as a draft, or put a draft on sale, by the plan's id.
  'plan.created',
  'plan.put_on_sale',
  // AIV-P5-077: an operator changed a draft plan, with the reason as note.
  'plan.edited',
  // AIV-P5-042: an operator marked, or unmarked, the default plan, by the plan's id.
  'plan.default_set',
  'plan.default_cleared',
  // AIV-P5-074: countries and VAT master data, by the published version's id.
  'vat.country_added',
  'vat.rate_added',
  'vat.country_retired',
  // AIV-P5-028: an operator started a workspace subscription (by its id), or gave a candidate account Plus (by the account id).
  'subscription.created',
  'subscription.complimentary_granted',
  // AIV-P4-005: what Stripe says of a candidate's Plus changed (by the account id): its status and the day it runs to.
  'subscription.plus_changed',
  // AIV-P1-558: an operator's decision on a skill the assistant proposed, by the proposal's id.
  'skill_proposal.approved',
  'skill_proposal.merged',
  'skill_proposal.rejected',
  // AIV-P2-184: what an operator did on a support request, by its id.
  'support.request_created',
  'support.team_replied',
  'support.note_added',
  'support.request_solved',
  'support.request_assigned',
  'support.request_viewed',
  'support.answer_saved',
  'support.answer_removed',
  // AIV-P2-189.
  'support.request_grouped',
  'support.problem_opened',
  'support.problem_fixed',
  // AIV-P2-198: a change to the operator team, by the operator row's id.
  'operator.added',
  'operator.changed',
  'operator.removed',
  // AIV-P5-060: every step of support access; the actor is who took it (for the clock's, the operator who asked).
  'support_access.requested',
  'support_access.approved',
  'support_access.refused',
  'support_access.ended',
  'support_access.withdrawn',
  'support_access.lapsed',
  'support_access.expired',
  // AIV-P5-083: an operator opened a part of the setup under an approved grant; the section's name.
  'support_access.read',
  // AIV-P2-190 to AIV-P2-192: an operator's message (its kind and how many it is for, never its words or who), and an
  // automatic rule switched or reworded.
  'news.created',
  'news.changed',
  'news.ended',
  'notification_rule.changed',
  // AIV-P2-200: a second person's OK, by the request's id: asked, agreed (in the transaction of the change) or refused.
  'approval.asked',
  'approval.agreed',
  'approval.refused',
  // AIV-P2-227: the person who asked took their own waiting request back.
  'approval.withdrawn',
  // AIV-P2-222: an Owner saved a month's costs, cash or goals (the month only, never an amount), or the decision day.
  'business.month_saved',
  'business.decision_day_set',
  // AIV-P2-202: an invitation to the operator team, by its id: made, sent again, taken back, accepted (by the invited).
  'operator.invited',
  'operator.invitation_resent',
  'operator.invitation_withdrawn',
  'operator.invitation_accepted',
  // AIV-P2-203: every session of an operator ended by another, by the operator row's id.
  'operator.signed_out',
  // AIV-P5-016: a website role request, by its id: handled, declined (with the operator's note) or deleted by the clock.
  'role_request.handled',
  'role_request.declined',
  'role_request.expired',
  // AIV-P5-073: a scoring model change log entry added or its sentence corrected, by the entry's id.
  'model_change.added',
  'model_change.corrected',
  // AIV-P5-047 to AIV-P5-051, AIV-P5-069: what was done to an invoice, by its id. A credit note is on its invoice's id.
  'invoice.drafted',
  'invoice.saved',
  'invoice.sent',
  'invoice.send_undone',
  'invoice.reminded',
  'invoice.paid',
  'invoice.credited',
  // AIV-P5-046: Credalent's own invoice details, or a workspace's (its id), changed: never what they say.
  'finance.settings_changed',
  'billing_details.changed',
  // AIV-P1-404: an operator set where a candidate's deletion request stands (no note: the reason is in the workspace's
  // log only, where erasure removes it), or sent a parked event again (the parked reason code as note).
  'candidate.deletion_request_marked',
  // AIV-P5-086, AIV-P5-085: an operator approved a deletion request, or ran its stuck erasure again; by the request's id.
  'candidate.erasure_approved',
  'candidate.erasure_rerun',
  // AIV-P5-061: a correction request, by its id: asked and confirmed by the candidate, sent to the workspaces or
  // closed by an operator, completed. Never what was asked.
  'privacy.correct_requested',
  'privacy.identity_verified',
  'privacy.sent_to_workspace',
  'privacy.completed',
  'privacy.closed',
  'outbox.event_requeued',
  // AIV-P2-204: an operator opened a company's people (by the workspace's id), emailed a member the way to sign in (by
  // the member's user id) or sent an invitation's new link (by the invitation's id); the workspace's id is in `after`.
  'ops.workspace_people_viewed',
  'member.sign_in_help_sent',
  'invitation.link_reissued',
  'invitation.address_changed',
  // AIV-P2-205: an operator's change of a company's owner, agreed by a second one: waiting for the owner's 3 days,
  // stopped by the owner, cancelled or applied by the worker. The workspace is the subject; user ids only.
  'owner.change_waiting',
  'owner.change_stopped',
  'owner.change_cancelled',
  'owner.changed',
] as const;
export type PlatformAction = (typeof PLATFORM_ACTIONS)[number];

/**
 * The only keys a platform entry's `before` and `after` may hold: platform values, never a candidate field (AIV-P2-053).
 * A new platform action with other values adds its keys here.
 */
export const PLATFORM_VALUE_KEYS: readonly string[] = [
  // AIV-P5-073: a model change log entry's version and its published sentence (the use case refuses any address in it).
  'modelVersion',
  'modelSentence',
  // AIV-P5-024: the scoring quality alert lines.
  'agreementMin',
  'overridesMax',
  'disputesMax',
  // AIV-P2-222.
  'month',
  'decisionOn',
  // AIV-P2-198: an operator's role, whether they are paused and their last day; never their email.
  'operatorRole',
  'operatorPaused',
  'operatorLastDay',
  // AIV-P2-231: whether an operator wants the bell's email.
  'operatorEmails',
  // AIV-P2-200: the operator action (a name from the permission map) a second person was asked to agree to.
  'operatorAction',
  'dailyTokenBudget',
  'status',
  // AIV-P5-086: how a deletion request was closed without an erasure (deleted_by_hand or withdrawn).
  'closedAs',
  // AIV-P2-190, AIV-P2-192: a message's kind and audience size; whether a rule is on and whether its words changed.
  'notificationKind',
  'recipients',
  'audienceRoles',
  'audienceScope',
  'serviceNews',
  'ruleKey',
  'ruleEnabled',
  'ruleReworded',
  'approvalRequired',
  // The catalogue editor (AIV-P2-045): version numbers, the entry kind (pack, competency), its pack key and position.
  'catalogueVersion',
  'publishedVersion',
  'revision',
  'entry',
  'packKey',
  'position',
  // AIV-P1-555: the lifecycle state an entry moved from and to (draft, published, deprecated, archived).
  'fromState',
  'toState',
  // AIV-P2-046: a regional hint's region key.
  'region',
  // AIV-P2-047: a job type entry's key.
  'jobTypeKey',
  // AIV-P1-556: a job family's key (a family entry, or the family a role was placed in).
  'family',
  // AIV-P1-558: a skill's key (a skill entry, or the skill a proposal became or joined); `skill` names it in a state change.
  'skillKey',
  'skill',
  // AIV-P1-683: a platform competency's key (a platformCompetency entry, or one a state change names).
  'competency',
  // AIV-P2-049: how many entries a published catalogue version adds, edits and retires.
  'added',
  'edited',
  'retired',
  // AIV-P5-026: a moderation decision, whether the listing stays published, and its workspace's opaque id.
  'decision',
  'published',
  'workspaceId',
  // AIV-P5-039: a feature of the feature master (its fixed key, label, group, type and routes).
  'featureKey',
  'featureLabel',
  'featureGroup',
  'featureType',
  'featureRoutes',
  // AIV-P5-027: a plan (its name, audience, exact price in minor units with the currency, period, visibility, status).
  'planName',
  'planAudience',
  'planPriceMinor',
  'planCurrency',
  'planPeriod',
  'planVisibility',
  'planStatus',
  // AIV-P5-076: how it is priced. AIV-P5-077: the other fields an edit of a draft can change.
  'planPricing',
  'planDescription',
  'planYearlyPriceMinor',
  'planVat',
  'planTrialDays',
  'planMembers',
  'planLiveJobs',
  'planExtraMemberMinor',
  'planEligibility',
  'planEndsAfterMonths',
  'planOnSaleFrom',
  // AIV-P5-040: every feature's value on a plan, as one string (`core.members=3, evidence.checks=200, interviews.live=addon 30000 AED`).
  'planFeatures',
  // AIV-P5-042: the default plan's name before and after.
  'defaultPlanName',
  // AIV-P5-074: a country's VAT rule (treatment, basis points, currency, start date) and the version that published it.
  'countryKey',
  'countryLabel',
  'vatTreatment',
  'vatRateBp',
  'vatCurrency',
  'effectiveFrom',
  'vatRetired',
  'vatVersion',
  // AIV-P5-028: a workspace subscription (opaque plan id, members, period, start day, payment, VAT rate in basis points,
  // the exact total in minor units with its currency) and the last day of a complimentary Plus. `workspaceId` is above.
  'subscriptionPlanId',
  'subscriptionMembers',
  'subscriptionPeriod',
  'subscriptionStartsOn',
  'subscriptionPayment',
  'subscriptionVatBp',
  'subscriptionTotalMinor',
  'subscriptionCurrency',
  'subscriptionEndsOn',
  // AIV-P5-041: the add-ons (feature keys) and overrides (key, value, last day), each as one string.
  'subscriptionAddons',
  'subscriptionOverrides',
  // AIV-P5-057: the day a change of plan or seats starts, and a trial's end day.
  'subscriptionEffectiveOn',
  'trialEndsOn',
  // AIV-P2-184: the message an operator sent and who holds a support request, by opaque id.
  'messageId',
  'assigneeUserId',
  // AIV-P2-189: the known problem a request was put in, by opaque id; null takes it out.
  'problemId',
  // AIV-P5-083: which part of a workspace's setup support opened.
  'section',
  // AIV-P5-056: the first admin's invitation, by id.
  'invitationId',
  // AIV-P5-084: the invitation an address change took back.
  'replacedInvitationId',
  // AIV-P5-047 to AIV-P5-051, AIV-P5-069: an invoice's number, status and total in minor units, and its credit note's id.
  'invoiceNumber',
  'invoiceStatus',
  'invoiceTotalMinor',
  'creditNoteId',
  // AIV-P2-205: a company's owner before and after by opaque user id, the role the old owner got, the operator who
  // agreed, whether a hand-over request ended with it, and why a waiting change ended (a code).
  'ownerUserId',
  'previousOwnerRole',
  'agreedBy',
  'handOverEnded',
  'ownerChangeEnded',
];

/** Actions where a person changes an outcome, so the reason must be written down. */
export const NOTE_REQUIRED: readonly Action[] = [
  'score.changed',
  'decision.recorded',
  'ai_budget.changed',
  'evidence.contradiction_resolved',
  'evidence.level_changed',
  'application.stage_changed',
  'job.closed',
  'job.reopened',
  'hire.recorded',
  'candidate.deletion_request_marked',
  'workspace.connector_enabled',
  'workspace.connector_disabled',
  'rubric.approved',
  'owner.change_waiting',
];

/** `operator` is a Credalent operator acting on a workspace from the console, by identity user id (ADR-012 point 8). */
export const ACTOR_TYPES = ['user', 'system', 'candidate', 'client', 'operator'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

/** `system` is Credalent itself and has no id; every other actor is an opaque id from its owning module. */
export type Actor = { type: 'system' } | { type: Exclude<ActorType, 'system'>; id: string };

/** The record the entry is about, by opaque id (`{ type: 'candidate', id }`). */
export type Subject = { type: string; id: string };

/** Ids, field names, enum values and numbers only: no names, contact details or free text about a candidate. */
export type Values = Record<string, string | number | boolean | null>;

export type NewEntry = {
  action: Action;
  subject: Subject;
  note?: string;
  before?: Values;
  after?: Values;
};

/**
 * An operator's action: the operator's identity user id, the target by opaque id when there is one, the reason, and
 * the values before and after a change (ids, enum values and numbers only, as for `NewEntry`).
 */
export type NewPlatformEntry = {
  actorId: string;
  action: PlatformAction;
  subject?: Subject;
  note?: string;
  before?: Values;
  after?: Values;
};

export type PlatformEntry = {
  id: string;
  occurredAt: Date;
  actorId: string;
  action: PlatformAction;
  subject: Subject | null;
  note: string | null;
  before: Values | null;
  after: Values | null;
};

export type AuditEntry = Required<Pick<NewEntry, 'action' | 'subject'>> & {
  id: string;
  workspaceId: string;
  occurredAt: Date;
  actor: Actor;
  note: string | null;
  /** The note was about a person who was erased (ADR-025): its text is gone; a reader shows "Removed on request". */
  noteRemoved?: true;
  before: Values | null;
  after: Values | null;
  correlationId: string | null;
};

/** One entry of a job's exported trail. */
export type JobTrailEntry = AuditEntry & { action: JobTrailAction };

/** The console's filter for the platform audit log (AIV-P2-053); every field optional, `to` exclusive. */
export const platformEntryQuerySchema = z
  .object({
    action: z.enum(PLATFORM_ACTIONS).optional(),
    actorId: z.uuid().optional(),
    targetId: z.uuid().optional(),
    from: z.date().optional(),
    to: z.date().optional(),
    // The id of the last entry of the previous page.
    cursor: z.uuid().optional(),
    pageSize: z.number().int().min(1).max(50).default(50),
  })
  .strict();
export type PlatformEntryQuery = z.input<typeof platformEntryQuerySchema>;
export type PlatformEntryFilter = z.output<typeof platformEntryQuerySchema>;

/** A platform entry as the operator bell reads it (AIV-P2-230): the note never leaves the database. */
export type PlatformNews = Omit<PlatformEntry, 'id' | 'note'>;

/** One page of the platform audit log, newest first. A full page has a cursor; the page after it may be empty. */
export type PlatformEntryPage = { entries: PlatformEntry[]; nextCursor: string | null };

const MESSAGES = {
  unknown_action: 'Unknown audit action',
  note_required: 'A note is required for this action',
  personal_data: 'Audit before and after values hold ids and field names only',
} as const;

export type AuditErrorCode = keyof typeof MESSAGES;

/** A refused audit write. The message never repeats the refused value (AGENTS.md 1.2). */
export class AuditError extends Error {
  readonly code: AuditErrorCode;
  constructor(code: AuditErrorCode) {
    super(MESSAGES[code]);
    this.name = 'AuditError';
    this.code = code;
  }
}

/**
 * The person a note is about (ADR-025): the candidate the entry is about, or the one its values name. Such a note is
 * stored in `audit.note`, which erasing the person deletes; the entry itself stays.
 */
export const personOf = ({ subject, after }: NewEntry): string | null =>
  subject.type === 'candidate' ? subject.id : typeof after?.['candidateId'] === 'string' ? after['candidateId'] : null;

/**
 * Value keys that name a person or free text (ADR-025): such text goes in the note, which erasure can remove, never in
 * `before` or `after`, which stay for ever. A person's field by a camel-case end (`displayName`, `candidateEmail`) or the
 * bare `email`, `phone` or `address`; free text by the whole key (`note`, `text`). A bare `name` is a workspace's
 * (branding) and `reason` an enum (`evidence.retried`), so neither is on it.
 */
const PERSONAL_KEY = /[a-z](?:Name|Email|Phone|Address)$|^(?:email|phone|address|note|comment|message|body|text)$/;

const EMAIL = /@/;
// A whole value of 7 to 15 digits once spaces, dots, dashes and brackets are removed (E.164 length).
const PHONE = /^\+?\d{7,15}$/;

// shortcut: catches email addresses and phone numbers only, not names; workspace entry keys are checked by PERSONAL_KEY only; any 7-15 digit value is refused, so a plain date (2026-11-18) is too, except the exceptions DAY_VALUES names (such as job.application_dates_changed: applicationsOpenOn and applicationsCloseOn, checked by z.iso.date().nullable()); add a zod schema per action when actions carry richer values
const looksPersonal = (value: Values[string]) =>
  typeof value === 'string' && (EMAIL.test(value) || PHONE.test(value.replace(/[\s().-]/g, '')));

/**
 * The values an action records as calendar days, checked by their own schema instead of the phone-like test, which a
 * plain date fails (AIV-P3-017: the days public applications open and close, before and after).
 */
const DAY_VALUES: Partial<Record<Action, readonly string[]>> = {
  'job.application_dates_changed': ['applicationsOpenOn', 'applicationsCloseOn'],
  'job.reopened': ['applicationsCloseOn'],
  'workspace.plan_changed': ['subscriptionEffectiveOn'],
  'workspace.trial_extended': ['trialEndsOn'],
  'subscription.ended': ['subscriptionEndsOn'],
  'subscription.deleted': ['trialEndsOn'],
  'subscription.end_cancelled': ['subscriptionEndsOn'],
};
const day = z.iso.date().nullable();
/**
 * A platform entry's calendar-day values (AIV-P5-074: the day a VAT rule starts; AIV-P5-028: the day a subscription
 * starts and the last day of a complimentary Plus), checked by `day`, not the phone-like test.
 */
const PLATFORM_DAY_KEYS: readonly string[] = [
  'decisionOn',
  'operatorLastDay',
  'effectiveFrom',
  'subscriptionStartsOn',
  'subscriptionEndsOn',
  'planOnSaleFrom',
  'subscriptionEffectiveOn',
  'trialEndsOn',
];

/** The longest reason a person gives for an audited action (AIV-P1-517). */
export const REASON_MAX = 1000;

/**
 * A person's reason for an audited action, recorded as its note (AIV-P1-517): 1 to 1,000 characters, refused when it
 * holds an email address or is a phone number (`looksPersonal`, as for values), so the reason cannot carry a
 * candidate's or client's contact detail into the log (AGENTS.md 1.2).
 */
export const auditReasonSchema = z
  .string()
  .trim()
  .min(1)
  .max(REASON_MAX)
  .refine((reason) => !looksPersonal(reason), 'personal_data');

/**
 * Throws unless `entry` may be written: a known action, a note where required, no contact details in values and no
 * personal or free-text key (`PERSONAL_KEY`) outside the note.
 */
export function assertValidEntry(entry: NewEntry): void {
  if (!ACTIONS.includes(entry.action)) throw new AuditError('unknown_action');
  if (NOTE_REQUIRED.includes(entry.action) && !entry.note?.trim()) throw new AuditError('note_required');
  const days = DAY_VALUES[entry.action] ?? [];
  for (const values of [entry.before, entry.after])
    if (
      values &&
      Object.entries(values).some(
        ([key, value]) =>
          PERSONAL_KEY.test(key) || (days.includes(key) ? !day.safeParse(value).success : looksPersonal(value)),
      )
    )
      throw new AuditError('personal_data');
}

// shortcut: a platform entry's note is the operator's free-text reason, checked for presence only, not for candidate
// fields; operators never see candidate data (ADR-012 point 7). Scan notes when the console shows them to others.
/**
 * Throws unless `entry` names a known platform action, has a note where required, and only platform keys
 * (`PLATFORM_VALUE_KEYS`) without contact details in its values.
 */
export function assertValidPlatformEntry(entry: NewPlatformEntry): void {
  if (!PLATFORM_ACTIONS.includes(entry.action)) throw new AuditError('unknown_action');
  // The deletion request's reason is written only to the workspace's log, whose note is deletable (ADR-025).
  const needsNote = entry.action !== 'candidate.deletion_request_marked';
  if (needsNote && (NOTE_REQUIRED as readonly string[]).includes(entry.action) && !entry.note?.trim())
    throw new AuditError('note_required');
  for (const values of [entry.before, entry.after])
    if (
      values &&
      (Object.keys(values).some((key) => !PLATFORM_VALUE_KEYS.includes(key)) ||
        Object.entries(values).some(([key, value]) =>
          PLATFORM_DAY_KEYS.includes(key) ? !day.safeParse(value).success : looksPersonal(value),
        ))
    )
      throw new AuditError('personal_data');
}
