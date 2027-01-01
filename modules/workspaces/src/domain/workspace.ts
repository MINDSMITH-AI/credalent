// A workspace is a tenant: one hiring team. Members belong to it with a role (ADR-005).

import { isAdmin } from './permissions.ts';

export const ROLES = ['owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'] as const;
export type Role = (typeof ROLES)[number];

/**
 * The roles a person can be invited as or changed to. Never `owner` (ADR-029 point 10): a workspace has one, its
 * creator, and it moves only by a hand-over. Mirrored by `invitation_role_check`.
 */
export const ASSIGNABLE_ROLES = [
  'admin',
  'recruiter',
  'hiring_owner',
  'interviewer',
] as const satisfies readonly Role[];
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/**
 * `paused` (AIV-P2-212): still on the team, with their role, grants and place, and refused like someone removed until
 * an admin resumes them (`pauseMember`, `resumeMember`).
 */
export const MEMBER_STATUSES = ['invited', 'active', 'paused', 'removed'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

/** ADR-009: an in-house team hires for itself; an agency recruits for clients. */
export const WORKSPACE_TYPES = ['in_house', 'agency'] as const;
export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];

/**
 * Only an active workspace takes new work. An operator suspends one with a reason (AIV-P2-037); its members still read
 * everything, and nothing is deleted, hidden or reordered (AGENTS.md 1.5, 1.8). While the pilot needs approval, a
 * sign-up's workspace starts `pending_approval` until an operator approves (`active`) or rejects it (AIV-P2-039).
 */
export const WORKSPACE_STATUSES = ['active', 'suspended', 'pending_approval', 'rejected'] as const;
export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];

/** An operator's reason for a status change: at least this many characters once trimmed. */
export const MIN_REASON_LENGTH = 10;

/**
 * What an operator may do to a workspace's status, from which status to which, the audit action it records, and whether
 * it needs a reason (approving does not).
 */
export const STATUS_CHANGES = {
  suspend: { from: 'active', to: 'suspended', action: 'workspace.suspended', reason: true },
  reactivate: { from: 'suspended', to: 'active', action: 'workspace.reactivated', reason: true },
  approve: { from: 'pending_approval', to: 'active', action: 'workspace.approved', reason: false },
  reject: { from: 'pending_approval', to: 'rejected', action: 'workspace.rejected', reason: true },
} as const satisfies Record<string, { from: WorkspaceStatus; to: WorkspaceStatus; action: string; reason: boolean }>;
export type StatusChange = keyof typeof STATUS_CHANGES;

export type Workspace = {
  id: string;
  type: WorkspaceType;
  name: string;
  company: string;
  hiringFocus: string;
  /** What "Something else" means, in the creator's words (AIV-P1-060); null for any other focus. Informs which job families to add; read by no assessment. */
  hiringFocusOther: string | null;
  /** Demo and test workspaces hold only synthetic people (AGENTS.md 1.1). */
  synthetic: boolean;
  status: WorkspaceStatus;
  createdAt: Date;
  /** The trial's last day (a Gulf day, `YYYY-MM-DD`); null for a workspace not on trial, or one that has subscribed. */
  trialEndsOn: string | null;
  /** The places of a trial an operator started (AIV-P5-056); null or absent otherwise. Read only while the trial runs. */
  trialSeats?: number | null;
};

/**
 * A workspace's platform facts for the operator console (ADR-012 point 6): metadata and a count, never a member, a
 * client or anything about a candidate.
 */
export type WorkspaceSummary = {
  id: string;
  name: string;
  type: WorkspaceType;
  createdAt: Date;
  synthetic: boolean;
  status: WorkspaceStatus;
  /** Members on the team, paused ones too (they keep their place); invited and removed members are not counted. */
  activeMembers: number;
  trialEndsOn: string | null;
  trialSeats?: number | null;
  /** With `trialSeats`: the members who use a place (ADR-029 point 12). */
  placeMembers?: number;
  /** Days an operator has added to the trial so far, of `MAX_TRIAL_EXTENSION_DAYS`. */
  trialExtendedDays: number;
  /** Shown on the console only (AIV-P5-057): nothing is refused because of it. Always false while the pilot runs. */
  trialEnded: boolean;
};

/** A workspace's status and created date, the console home's counts (AIV-P2-051): an opaque id, never a name. */
export type WorkspaceStatusFact = Pick<WorkspaceSummary, 'id' | 'status' | 'createdAt' | 'trialEnded'>;

/** What the operator bell reads of a workspace (AIV-P2-230): platform facts, never a member. */
export type WorkspaceBellFact = Pick<WorkspaceSummary, 'id' | 'name' | 'status' | 'createdAt' | 'trialEndsOn'>;

/** What the console lists a workspace as: an active one whose trial ended counts as that, not as Active. */
export const LISTED_STATUSES = [...WORKSPACE_STATUSES, 'trial_ended'] as const;
export type ListedStatus = (typeof LISTED_STATUSES)[number];
export const listedStatus = ({ status, trialEnded }: { status: WorkspaceStatus; trialEnded: boolean }): ListedStatus =>
  status === 'active' && trialEnded ? 'trial_ended' : status;

/**
 * The workspace a user works in (AIV-P2-060): the pointer while they are still an active member there, otherwise their
 * oldest active membership (`memberOf` is oldest first), or null when they have none. Workspace status is not weighed:
 * a suspended or pending workspace is still theirs, and the web app shows its paused or waiting page.
 */
export const pickActiveWorkspace = (current: string | null, memberOf: string[]): string | null =>
  current && memberOf.includes(current) ? current : (memberOf[0] ?? null);

/**
 * Input plus output AI tokens a workspace may spend per UTC day (AIV-P0-033, AIV-P2-038): the platform default, and the
 * bounds of an operator's per-workspace override. Mirrored by `workspace_ai_daily_token_budget_check`.
 * A pilot day (AIV-P1-165): 1 job draft (795 + 2,043) + 30 CVs read and mapped (9,003 + 6,067 each), every call asked
 * twice = 909,876 tokens, from the largest calls on dev to 28 Nov 2026; the default is 2.2 times that (workspace.test.ts).
 */
export const AI_DAILY_TOKEN_BUDGET = { default: 2_000_000, min: 100_000, max: 10_000_000 } as const;

/** One workspace's AI token use for the operator console: its daily budget and the tokens spent per UTC day. */
export type AiTokenUse = {
  /** The budget in force: the operator's override, or the platform default. */
  dailyBudget: number;
  /** True when an operator set `dailyBudget`; false for the platform default. */
  overridden: boolean;
  /** Tokens per UTC day (`YYYY-MM-DD`), newest (today) first, one entry per day of the window, 0 when no call. */
  days: { day: string; tokens: number }[];
};

const DAY_MS = 86_400_000;

/** The `count` UTC days ending on `today` (`YYYY-MM-DD`), newest first, with 0 tokens for a day with no use. */
export function usageWindow(today: string, count: number, used: { day: string; tokens: number }[]) {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => {
    const day = new Date(end - i * DAY_MS).toISOString().slice(0, 10);
    return { day, tokens: used.find((u) => u.day === day)?.tokens ?? 0 };
  });
}

export type Member = {
  userId: string;
  workspaceId: string;
  role: Role;
  status: MemberStatus;
  /** The job title shown in the app, such as "CPO, Payments"; null when none was given. */
  title: string | null;
};

/** On the team: active or paused. A paused person keeps their role, grants and place (AIV-P2-212). */
export const onTeam = ({ status }: Pick<Member, 'status'>): boolean => status === 'active' || status === 'paused';

/** An agency's client (ADR-005 point 6). Not a tenant: it only scopes jobs for hiring owners and interviewers. */
export type Client = { id: string; name: string; archivedAt: Date | null };

/** Access to one job, or to every current and future job of one client. Exactly one of the two is set. */
export type JobGrant = {
  id: string;
  userId: string;
  jobId: string | null;
  clientId: string | null;
  grantedBy: string;
  grantedAt: Date;
};

const MESSAGES = {
  forbidden: 'Only the owner or an admin can change roles, and never the owner’s',
  not_found: 'No such member in this workspace',
  last_admin: 'A workspace needs at least one admin',
  undo_open: 'This person can still undo the hand-over. They give that up first, or it ends after 7 days.',
  not_admin: 'The new owner must be an active admin of this workspace.',
  no_owner: 'This workspace has no owner to replace.',
  owner_change_waiting: 'A change of owner is already waiting for this workspace.',
  owner_not_told: 'The owner cannot be told by email here, so the owner cannot be changed.',
  not_agency: 'Only agency workspaces have clients.',
  has_clients: 'Archive every client before making this workspace an in-house team.',
  client_exists: 'A client with this name already exists.',
  client_name: "Enter the client's name.",
  client_not_found: 'No such client in this workspace',
  grant_role: 'Only hiring owners and interviewers get job access.',
  owner_role: 'Only an active hiring owner, admin or owner can be a job’s hiring owner.',
  not_synthetic: 'Only a synthetic demo workspace can be seeded or purged.',
  no_workspace: 'No such workspace',
  status_conflict: 'The workspace status has changed. Reload and try again.',
  no_trial: 'This workspace has no trial to extend.',
  trial_cap: 'A trial can be extended by 30 days in total. Start a subscription instead.',
  reason_required: 'Give a reason of at least 10 characters.',
  jobs_required: 'Choose the jobs this person works on.',
  jobs_not_allowed: 'Admins and recruiters see every job; they are not given jobs.',
  invitation_invalid: 'This invitation is no longer valid. Ask your workspace admin for a new one.',
  invitation_email: 'This invitation was sent to another email address.',
  access_changed: 'This person’s access has already changed. Reload and try again.',
  already_member: 'This person is already a member of the workspace.',
  invitations_invalid: 'Add 1 to 20 whole email addresses, each once, and at most 500 characters of your own words.',
  group_exists: 'A group with this name already exists.',
  group_name: 'Enter a name of up to 80 characters.',
  group_not_found: 'No such group in this workspace',
  group_leader: 'The leader must be a member of the group. Choose another leader first.',
  group_clients_only: 'In an agency a group holds clients; a job follows its client.',
  has_group_jobs: 'Take every job out of its group before making this workspace an agency.',
  group_target_taken: 'This client or job is already in a group.',
  join_public_domain: 'This needs a company email address, not one from a public email provider.',
  join_not_offered: 'You cannot ask to join this workspace.',
  join_already_asked: 'Your request is already waiting for an answer.',
  join_request_invalid: 'This request is no longer waiting for an answer.',
  choice_role: 'Only a recruiter is given a choice for one job.',
  name_taken: 'A workspace with this name already exists.',
} as const;

export type WorkspaceErrorCode = keyof typeof MESSAGES;

/** A refused workspace operation. `forbidden` maps to HTTP 403 at the edge (AIV-P0-010). */
export class WorkspaceError extends Error {
  readonly code: WorkspaceErrorCode;
  constructor(code: WorkspaceErrorCode) {
    super(MESSAGES[code]);
    this.name = 'WorkspaceError';
    this.code = code;
  }
}

/** The person `actorUserId` manages: as `assertMayManage`, but for the refusal of oneself. */
function managed(members: Member[], actorUserId: string, targetUserId: string): Member {
  const actor = members.find((m) => m.userId === actorUserId && m.status === 'active');
  if (!actor || !isAdmin(actor.role)) throw new WorkspaceError('forbidden');
  const target = members.find((m) => m.userId === targetUserId && m.status !== 'removed');
  if (!target) throw new WorkspaceError('not_found');
  if (target.role === 'owner') throw new WorkspaceError('forbidden');
  return target;
}

/**
 * Throws unless `actorUserId` may change `targetUserId` at all (AIV-P2-212): only the active owner or an active admin
 * (`forbidden`), a person of this workspace (`not_found`), never the owner and never oneself (`forbidden`).
 */
export function assertMayManage(members: Member[], actorUserId: string, targetUserId: string): void {
  if (managed(members, actorUserId, targetUserId).userId === actorUserId) throw new WorkspaceError('forbidden');
}

/**
 * Throws unless `actorUserId` may give `targetUserId` the role `role`, given every member of the workspace: who may is
 * `assertMayManage`, and nobody is made owner this way (`forbidden`, ADR-029 point 10): it moves only by a hand-over.
 * While a workspace has no owner, its last active admin cannot stop being one, which is said first (`last_admin`).
 * Removing a member asks the same.
 */
export function assertCanChangeRole(members: Member[], actorUserId: string, targetUserId: string, role: Role): void {
  const target = managed(members, actorUserId, targetUserId);
  if (role === 'owner') throw new WorkspaceError('forbidden');
  // A workspace that has no owner (one made before the owner role, ADR-029 point 10) keeps the rule it had: its last
  // active admin cannot stop being one.
  const active = members.filter((m) => m.status === 'active');
  const admins = active.filter((m) => m.role === 'admin');
  if (!active.some((m) => m.role === 'owner') && role !== 'admin' && admins.length === 1 && admins[0] === target)
    throw new WorkspaceError('last_admin');
  assertMayManage(members, actorUserId, targetUserId);
}

/** What a tool a person confirms in Credalent applies later (AIV-P1-548): the assistant that prepared it and its fields. */
export type PreparedInput = { client: string; fields: Record<string, unknown> };

/** What the AI ledger sums; the same names as `@credalent/ai`'s `AI_CALL_COUNTERS` (an integration test compares them). */
export const AI_CALL_COUNTERS = [
  'requests',
  'answers',
  'answered',
  'rejectedSchema',
  'rejectedCitation',
  'secondAsks',
  'droppedCitations',
  'wrongLines',
  'contentFiltered',
  'budgetRefused',
  'unavailable',
  'tooLong',
  'fallbacks',
  'inputTokens',
  'cachedInputTokens',
  'cacheReportedInputTokens',
  'outputTokens',
  'costMicros',
] as const;

/** One AI request's counts with what they are summed by; `day` is the UTC day, `YYYY-MM-DD`. Never a job, a person or text. */
export type AiCallEntry = Record<(typeof AI_CALL_COUNTERS)[number], number> & {
  workspaceId: string;
  day: string;
  task: string;
  templateVersion: string;
  deployment: string;
};

/**
 * A workspace's AI ledger for the operator console (AIV-P2-253): its rows from a day on, and the first day each task
 * and template version was counted (a version's release, for a task that scores nobody again). Counts only.
 */
export type AiCallUse = {
  rows: AiCallEntry[];
  firstDays: { task: string; templateVersion: string; firstDay: string }[];
};
