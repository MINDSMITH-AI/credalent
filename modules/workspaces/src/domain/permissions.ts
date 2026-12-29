import type { JobGrant, Role, WorkspaceStatus } from './workspace.ts';

// Which roles may take each action (AIV-P0-010). A job-scoped action also needs, for a hiring owner or interviewer, a
// job grant covering the record's job (ADR-005 point 6). Screen tickets add their actions here. `reads: true` marks an
// action that changes nothing, so it stays open while the workspace waits for approval or was not approved; a suspended
// workspace refuses every action, reads too.
export const PERMISSIONS = {
  'job.create': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // Listing is workspace-wide; the jobs repository and row-level security narrow it to granted jobs (AIV-P1-005).
  'job.list': {
    reads: true,
    scope: 'workspace',
    roles: ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'],
  },
  'job.view': { reads: true, scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'] },
  'rubric.edit': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  // Publishing lists the job on the candidate site (AIV-P1-015).
  'job.publish': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  'workspace.settings': { scope: 'workspace', roles: ['owner', 'admin'] },
  // Seeing the workspace's API keys (names and dates, never a key, AIV-P2-171); only an admin creates or revokes one
  // (`workspace.settings`).
  'api_key.view': { reads: true, scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  'client.manage': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  'job_access.manage': { scope: 'workspace', roles: ['owner', 'admin'] },
  'job_access.view': { reads: true, scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // The job's hiring owner gets that job's grant with it (AIV-P1-056); whoever adds or edits the job sets it.
  'job.assign_owner': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // Assigning or changing a job's hiring owner from the job header is the admin's alone (AIV-P1-097); adding a job
  // still sets its owner under job.assign_owner.
  'job.change_owner': { scope: 'job', roles: ['owner', 'admin'] },
  // Inviting, revoking invitations and removing members (AIV-P1-003).
  'member.invite': { scope: 'workspace', roles: ['owner', 'admin'] },
  // Inviting one job's hiring owner from Add a job and the job header (AIV-P1-280), or a guest interviewer from the
  // Schedule dialog (AIV-P1-281), granted that job only; the caller checks the job is the workspace's.
  'job.invite': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // A one-job hiring-owner invitation's invitee becomes that job's owner as they accept it (AIV-P1-297), only then, and
  // only for a job with none: the web app's accept flow is the one caller. Admins hold every action, as they may also
  // assign an owner from the header (AIV-P1-097).
  'job.accept_owner': { scope: 'job', roles: ['owner', 'admin', 'hiring_owner'] },
  // Recruiters approve their jobs' rubrics; the hiring owner only what was sent to them (ADR-014, AIV-P1-083).
  'rubric.approve': { scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner'] },
  // Moving a job between its five stages (AIV-P1-067); the jobs module refuses leaving "defining rubric" unapproved.
  'job.change_stage': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  // Correcting a job's title, description and location (AIV-P1-207); never its rubric.
  'job.edit_details': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  'candidate.create': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  'candidate.view': {
    reads: true,
    scope: 'job',
    roles: ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'],
  },
  // Every candidate's evidence by competency on one job (AIV-P1-105): not interviewers, who see the candidates they
  // interview, not the others'.
  'evidence.matrix': { reads: true, scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner'] },
  // Reading where a job's evidence requests stand (AIV-P1-105): those who send them; a read, so a paused workspace keeps it.
  'evidence_request.view': { reads: true, scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // Duplicate applicants (AIV-P1-018): recruiters see possible duplicates and merge them; only an admin undoes a merge.
  'candidate.duplicates': { reads: true, scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  'candidate.merge': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  'candidate.unmerge': { scope: 'workspace', roles: ['owner', 'admin'] },
  // Correcting the name read from a CV (AIV-P1-165), with a reason, audited.
  'candidate.rename': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // Archiving and restoring a person (AIV-P2-140): workspace-wide, so job-scoped roles are refused.
  'candidate.archive': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // Approving a candidate's own deletion request, which erases them across every module (AIV-P1-406): admins only.
  'candidate.erase': { scope: 'workspace', roles: ['owner', 'admin'] },
  // AIV-P5-061: a candidate's correction request: read what they say is wrong, and mark it done.
  'candidate.correct': { scope: 'workspace', roles: ['owner', 'admin'] },
  // Team notes on a candidate for a job (AIV-P1-208): everyone on the job adds them; only the author deletes theirs.
  'candidate.note': { scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'] },
  // Marking an AI output helpful, not helpful or corrected (AIV-P1-126): the people who act on it, not interviewers.
  'ai_feedback.record': { scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner'] },
  // Calibrate (AIV-P2-070): the recruiter and the job's hiring owner judge six candidates; interviewers see the
  // candidates they interview, not the others'.
  'calibration.record': { scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner'] },
  'calibration.view': { reads: true, scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner'] },
  'scorecard.submit': { scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'] },
  // Interviews (AIV-P2-001): recruiters plan them; everyone on the job sees and holds them, and the interviews module
  // narrows hiring owners and interviewers to the interviews they hold, interviewers' views to their own.
  'interview.schedule': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  // Moving new applications out of the Inbox, to full assessment or saved for later (AIV-P1-023).
  'application.triage': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  'interview.view': {
    reads: true,
    scope: 'job',
    roles: ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'],
  },
  'interview.conduct': { scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'] },
  // Decision packs (AIV-P2-009): recruiters prepare them and record the decisions and the hire; the hiring owner
  // reviews (AIV-P1-217, owner decision on #677).
  'pack.prepare': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  'pack.view': { reads: true, scope: 'job', roles: ['owner', 'admin', 'recruiter', 'hiring_owner'] },
  'decision.record': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  // Emailing a job's candidates from Message candidates (AIV-P2-073, AIV-P2-074): decision emails and the recruiter's own
  // message, by the members who record the decisions; never a hiring owner or an interviewer.
  'candidate.message': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  // Downloading a job's audit trail as CSV (AIV-P2-133): names, reasons and scores of every candidate on the job, so not
  // the job-scoped roles. A read: a paused workspace can still take its trail out.
  'audit.export': { reads: true, scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  // Downloading a job's ranking as CSV (AIV-P1-209): every candidate's name, stage and scores, so not the job-scoped
  // roles. A read, like the trail.
  'ranking.export': { reads: true, scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  // Workspace metrics on Main and Desk (AIV-P2-024): they count across every job, so not job-scoped roles.
  'insights.view': { reads: true, scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // A workspace's own baseline on the value dashboard (AIV-P2-025): the people who read the metrics.
  'insights.baseline': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // Adding a work link on a candidate's application, which is then read (AIV-P1-076): the recruiter's statement about
  // where the work is, so admins and recruiters only (AIV-P1-469).
  'application.add_link': { scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  // Uploading a CV or evidence file, and reading one's own upload's status (AIV-P0-016).
  'file.upload': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // Downloading a clean file: raw candidate files are for admins and recruiters; hiring owners and interviewers see
  // summaries and sources (AGENTS.md 1.9, AIV-P1-091).
  'file.download': { reads: true, scope: 'job', roles: ['owner', 'admin', 'recruiter'] },
  // Asking the assistant and confirming its proposals (AIV-P2-028, AIV-P2-030): the recruiter's drawer. Each read and
  // each confirmed command is also checked by its own module, with the member's job scope. So it is not one of
  // `CANDIDATE_DATA_ACTIONS` (AIV-P2-220): a recruiter in a group asks on their role, and reads their jobs only.
  'assistant.ask': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // Reading one's own name, role and workspace from a connected assistant (AIV-P1-226, the MCP tool `whoami`), and
  // listing and disconnecting one's own connected apps (AIV-P1-228). Disconnect writes (a revocation and its audit
  // entry) yet stays open while the workspace waits for approval on purpose: it only takes access away.
  // The workspace library (AIV-P1-559): its own competencies, skills, role templates and evidence policy. It spans every
  // job, so never the job-scoped roles (ADR-005 point 6): a hiring owner granted one job cannot read it. Recruiters read
  // it and start jobs from its templates; only an admin changes it (which also needs a second factor, AIV-P1-396).
  'library.read': { reads: true, scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  'library.manage': { scope: 'workspace', roles: ['owner', 'admin'] },
  // Asking the Credalent team for help and following the answer (AIV-P2-184): every member; the support module narrows a
  // request to its asker and admins. Like every action it is refused while the workspace is suspended (AIV-P2-037).
  // Support access (AIV-P5-060, ADR-030): the owner and admins only, so each also needs a fresh second factor. Approving is a write.
  // Refusing, ending and reading stay open while the workspace waits for approval. While it is suspended nobody reaches
  // them, and an operator's grant reads nothing (supportAccess.ts `readUnderGrant`).
  'support_access.approve': { scope: 'workspace', roles: ['owner', 'admin'] },
  'support_access.stop': { reads: true, scope: 'workspace', roles: ['owner', 'admin'] },
  'support.request': {
    reads: true,
    scope: 'workspace',
    roles: ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'],
  },
  // ADR-029 points 9 and 10: the plan and payments, and asking an admin to take the workspace over, are the owner's
  // alone. The plan page is a read.
  'workspace.plan': { reads: true, scope: 'workspace', roles: ['owner'] },
  'owner.hand_over': { scope: 'workspace', roles: ['owner'] },
  // Saying yes or no to a hand-over, and undoing one: the use case lets only the person the request names do it.
  'owner.hand_over_answer': { scope: 'workspace', roles: ['owner', 'admin'] },
  // "What each role can do" (AIV-P2-208, ADR-029 point 9): the role names, how many hold each and what each may do, for
  // the people who work across the workspace. The team list itself stays on `member.invite`.
  'team.roles': { reads: true, scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  // Groups (AIV-P2-214, ADR-029 point 11) and a recruiter's choice for one job (AIV-P2-215): the owner and admins.
  'group.view': { reads: true, scope: 'workspace', roles: ['owner', 'admin'] },
  'group.manage': { scope: 'workspace', roles: ['owner', 'admin'] },
  // Seeing the group one leads and adding people to it (AIV-P2-216). The role alone gives nothing: the use cases ask
  // whether this recruiter leads the group, so one who leads none is refused.
  'group.lead': { scope: 'workspace', roles: ['owner', 'admin', 'recruiter'] },
  'member.self': {
    reads: true,
    scope: 'workspace',
    roles: ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'],
  },
} as const satisfies Record<string, { scope: 'workspace' | 'job'; roles: readonly Role[]; reads?: true }>;

export type Action = keyof typeof PERMISSIONS;

/** The record's job, and the job's agency client if it has one. */
export type JobResource = { jobId: string; clientId?: string | null };

/**
 * Passed as the resource where an entry point names no single job and what follows is narrowed to the caller's jobs,
 * or checks the stored record's job itself (ADR-029 point 11): a recruiter in a group passes on their role, as a
 * recruiter in none does. Hiring owners and interviewers are still refused, as with no job named.
 */
export const JOBS_IN_REACH: JobResource = Object.freeze({ jobId: 'jobs-in-reach' });

/**
 * Workspace actions that read or change candidate data, or figures made of it. A recruiter in a group takes them only
 * on a job they name and reach (ADR-029 point 11): with no job, the candidate could be on a job outside their groups.
 */
export const CANDIDATE_DATA_ACTIONS: readonly Action[] = [
  'candidate.create',
  'candidate.duplicates',
  'candidate.merge',
  'candidate.rename',
  'candidate.archive',
  'evidence_request.view',
  'file.upload',
  'insights.view',
  'insights.baseline',
];

/** Roles that see only the jobs they are granted; the owner, admins and recruiters see the whole workspace. */
export const JOB_SCOPED_ROLES: readonly Role[] = ['hiring_owner', 'interviewer'];

/**
 * What to throw when a job's record is not found: row-level security hides another job's records from a hiring owner
 * and an interviewer (AIV-P1-410), so for them it stays the refusal (403) it was before, which says nothing about
 * whether the record exists. Anyone else gets `notFound`, a recruiter in a group too (AIV-P2-219).
 */
export const missingJobRecord = (ctx: { role: Role }, notFound: Error): Error =>
  JOB_SCOPED_ROLES.includes(ctx.role) ? new ForbiddenError() : notFound;

/** The owner holds every admin right (ADR-029 point 9): ask this wherever an admin may do something. */
export const isAdmin = (role: Role): boolean => role === 'owner' || role === 'admin';

/** The owner, admins and recruiters: they see every job, and only they use a place (ADR-029 point 12). */
export const recruits = (role: Role): boolean => !JOB_SCOPED_ROLES.includes(role);

/** A grant covers the resource when it names that job, or the job's client (so also the client's future jobs). */
export const grantsCover = (grants: Pick<JobGrant, 'jobId' | 'clientId'>[], { jobId, clientId }: JobResource) =>
  grants.some((g) => g.jobId === jobId || (!!clientId && g.clientId === clientId));

/**
 * The grant change when a job's hiring owner goes from `previous` to `next` (AIV-P1-056): the new owner gets a grant
 * on that job, the previous one loses it. Only the job grant: a client grant they hold is a separate row and stays.
 */
export const ownerGrantChange = (previous: string | null, next: string | null) => ({
  grant: next !== previous ? next : null,
  revoke: previous !== next ? previous : null,
});

/** A refused request: not a member of the workspace, or the role or job grant does not allow the action. HTTP 403. */
export class ForbiddenError extends Error {
  constructor() {
    super('Forbidden');
    this.name = 'ForbiddenError';
  }
}

/**
 * Refused because the workspace is not active (AIV-P2-037, AIV-P2-039): a suspended one is refused everything, one
 * waiting for approval or not approved all but reads. A `ForbiddenError`, so every caller that maps a refusal to HTTP 403 maps this one too.
 */
export class WorkspacePausedError extends ForbiddenError {
  readonly status: WorkspaceStatus;
  constructor(status: WorkspaceStatus) {
    super();
    this.name = 'WorkspacePausedError';
    this.status = status;
  }
}

/** Refused because an admin-only action needs a second factor the session has not proven (AIV-P1-396). HTTP 403. */
export class SecondFactorRequiredError extends ForbiddenError {
  constructor() {
    super();
    this.name = 'SecondFactorRequiredError';
  }
}

/**
 * Whether only the owner and admins (or the owner alone) may take `action`: such actions also need a second factor in
 * the session (AIV-P1-396).
 */
export const adminOnly = (action: Action): boolean => (PERMISSIONS[action].roles as readonly Role[]).every(isAdmin);

/**
 * Whether `action` may run in a workspace with `status`: anything in an active one, nothing in a suspended one (owner,
 * 17 Dec 2026, AIV-P2-037), only reads while it waits for approval or was not approved.
 */
export const allowedWhile = (status: WorkspaceStatus, action: Action) =>
  status === 'active' || (status !== 'suspended' && 'reads' in PERMISSIONS[action]);
