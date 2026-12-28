import type { NewEntry, NewPlatformEntry, PlatformAction } from '@credalent/audit';
import type { Branding } from '../domain/branding.ts';
import type { Reach } from '../domain/groups.ts';
import type { HandOver } from '../domain/handOver.ts';
import type { OwnerChange } from '../domain/ownerChange.ts';
import type { Invitation } from '../domain/invitation.ts';
import { JOB_SCOPED_ROLES, recruits } from '../domain/permissions.ts';
import {
  assertCanChangeRole,
  type Client,
  type JobGrant,
  type Member,
  type MemberStatus,
  type PreparedInput,
  type Role,
  type Workspace,
  type WorkspaceStatus,
  type WorkspaceType,
} from '../domain/workspace.ts';
import type { WorkspaceContext } from './context.ts';
import type { GroupStore } from './groups.ts';
import type { JoinStore } from './join.ts';
import { assertUndoKept, endOwnerChange, endRequestTo } from './handOver.ts';

/** The store a use case sees inside one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type WorkspaceStore = {
  /** Also adds it to the platform directory (ADR-012 point 6). */
  insertWorkspace(
    workspace: Omit<Workspace, 'createdAt' | 'trialEndsOn'> & { trialEndsOn?: string },
  ): Promise<Workspace>;
  /** False, with nothing written, when the user is already a member. */
  insertMember(member: Omit<Member, 'title'> & { title?: string | null }): Promise<boolean>;
  findWorkspace(workspaceId: string): Promise<Workspace | null>;
  /**
   * The workspace row under FOR KEY SHARE until commit: every request context holds it, so an operator's status change
   * (which locks FOR UPDATE) waits for work in flight to finish, up to the lock timeout (then a 55P03 DbQueryError and
   * the operator retries), and work that starts later reads the new status.
   */
  shareWorkspace(workspaceId: string): Promise<Workspace | null>;
  /** Points the user's active workspace here (not workspace-owned; see the schema). */
  setActiveWorkspace(userId: string, workspaceId: string): Promise<void>;
  /** Clears the user's active-workspace pointer when it names this workspace (their membership here ended). */
  clearActiveWorkspace(userId: string, workspaceId: string): Promise<void>;
  findMember(workspaceId: string, userId: string): Promise<Member | null>;
  /** The member and when they were first added. */
  findMemberSince(workspaceId: string, userId: string): Promise<(Member & { since: Date }) | null>;
  listMembers(workspaceId: string): Promise<Member[]>;
  /** Every member, locked until commit, so two concurrent role changes cannot both remove an admin. */
  lockMembers(workspaceId: string): Promise<Member[]>;
  updateRole(workspaceId: string, userId: string, role: Role): Promise<void>;
  /**
   * The workspace row under FOR NO KEY UPDATE until commit, so a type change and an added client cannot interleave. Not
   * FOR UPDATE: that would conflict with the KEY SHARE every request context holds, and two such requests would
   * deadlock.
   */
  lockWorkspace(workspaceId: string): Promise<Workspace | null>;
  /**
   * The workspace row under FOR UPDATE until commit, for a status change: it waits for the requests in flight, up to the
   * lock timeout (a 55P03 DbQueryError; the operator retries).
   */
  lockWorkspaceStatus(workspaceId: string): Promise<(Workspace & { trialExtendedDays: number }) | null>;
  updateType(workspaceId: string, type: WorkspaceType): Promise<void>;
  updateStatus(workspaceId: string, status: WorkspaceStatus): Promise<void>;
  updateTrial(workspaceId: string, endsOn: string, extendedDays: number): Promise<void>;
  /**
   * Deletes the workspace with its members, clients, job grants, settings, connector confirmations, active-workspace
   * pointers and directory row.
   */
  deleteWorkspace(workspaceId: string): Promise<void>;
  /** Clients that are not archived. */
  countClients(workspaceId: string): Promise<number>;
  listClients(workspaceId: string): Promise<Client[]>;
  findClient(workspaceId: string, clientId: string): Promise<Client | null>;
  /** Throws `WorkspaceError('client_exists')` when the name is taken, whatever its case. */
  insertClient(workspaceId: string, client: { id: string; name: string }): Promise<Client>;
  /** Throws `WorkspaceError('client_exists')` when the name is taken; false when there is no such client. */
  renameClient(workspaceId: string, clientId: string, name: string): Promise<boolean>;
  /** Archives the client (keeps the first archive time); false when there is no such client. */
  archiveClient(workspaceId: string, clientId: string): Promise<boolean>;
  /** The stored settings value (AIV-P1-051), or null when the workspace has never changed one. */
  readSettings(workspaceId: string): Promise<Record<string, unknown> | null>;
  /** The stored accent and logo; null when the workspace never saved its branding. */
  readBranding(workspaceId: string): Promise<Pick<Branding, 'accent' | 'logoFileId' | 'brandColor'> | null>;
  /** Sets the workspace's name and its branding row, in the caller's transaction. */
  writeBranding(workspaceId: string, value: Branding, updatedBy: string): Promise<void>;
  writeSettings(workspaceId: string, value: Record<string, unknown>, updatedBy: string): Promise<void>;
  /** A write tool's preview awaiting its confirm call (AIV-P1-230). */
  insertConfirmation(
    workspaceId: string,
    confirmation: {
      id: string;
      userId: string;
      tool: string;
      inputHash: string;
      input: PreparedInput | null;
      expiresAt: Date;
    },
  ): Promise<void>;
  /** This user's confirmation, used or expired ones too; null when there is none of theirs with that id. */
  findConfirmation(
    workspaceId: string,
    id: string,
    userId: string,
  ): Promise<{
    tool: string;
    inputHash: string;
    input: PreparedInput | null;
    expiresAt: Date;
    usedAt: Date | null;
  } | null>;
  /**
   * Marks the confirmation used when it is this user's, for this tool and input hash, unused and unexpired at `at`: true
   * then, false with nothing written otherwise. Of two concurrent calls only one gets true.
   */
  useConfirmation(
    workspaceId: string,
    match: { id: string; userId: string; tool: string; inputHash: string; at: Date },
  ): Promise<boolean>;
  /** Every grant in the workspace, or only one member's. */
  listGrants(workspaceId: string, userId?: string): Promise<JobGrant[]>;
  /** Null when the member already holds this grant. */
  insertGrant(workspaceId: string, grant: Omit<JobGrant, 'grantedAt'>): Promise<JobGrant | null>;
  /** The deleted grant, or null when there was none. */
  deleteGrant(workspaceId: string, grantId: string): Promise<JobGrant | null>;
  /** The member's grant on that one job, deleted; null when there was none. Client grants are untouched. */
  deleteJobGrant(workspaceId: string, userId: string, jobId: string): Promise<JobGrant | null>;
  /** The member's deleted grants. */
  deleteGrantsOf(workspaceId: string, userId: string): Promise<JobGrant[]>;
  insertInvitation(
    workspaceId: string,
    invitation: Omit<Invitation, 'acceptedAt' | 'revokedAt' | 'createdAt'> & {
      tokenHash: string;
      requestKey?: string;
    },
  ): Promise<Invitation>;
  /**
   * The invitations an "Add people" send with this key made (AIV-P2-209), oldest first; none for a new key. Holds the key
   * to commit, so a second send with it waits for the first and then finds its invitations.
   */
  claimInvitationRequest(workspaceId: string, requestKey: string): Promise<Invitation[]>;
  /** Invitations neither accepted nor revoked (open or expired), newest first. */
  listInvitations(workspaceId: string): Promise<Invitation[]>;
  /** The invitation with this token hash; null when none. `lock` holds it until commit, so two accepts cannot both join. */
  findInvitationByHash(workspaceId: string, tokenHash: string, lock: boolean): Promise<Invitation | null>;
  /**
   * Replaces the token hash and expiry of an invitation neither accepted nor revoked, in one update, and marks how the
   * new link is sent (`link`: the admin now holds it); the invitation, or null when there is no such open one.
   */
  replaceInvitationToken(
    workspaceId: string,
    invitationId: string,
    tokenHash: string,
    expiresAt: Date,
    channel: Invitation['channel'],
  ): Promise<Invitation | null>;
  /** Sets `acceptedAt` or `revokedAt` on an invitation neither accepted nor revoked; false when it was. */
  closeInvitation(
    workspaceId: string,
    invitationId: string,
    field: 'acceptedAt' | 'revokedAt',
    at: Date,
  ): Promise<boolean>;
  /** Adds the user as an active member with `role`, or makes an invited or removed member active with it. */
  activateMember(member: Omit<Member, 'status'>): Promise<void>;
  /** Whoever adds this person to the workspace takes turns until commit, also before they have a member row. */
  lockPerson(workspaceId: string, userId: string): Promise<void>;
  updateMemberStatus(workspaceId: string, userId: string, status: MemberStatus): Promise<void>;
  /** The workspace's one hand-over request (AIV-P2-206); null when there is none. */
  readHandOver(workspaceId: string): Promise<HandOver | null>;
  /** Stores the request, in place of the one the workspace had. */
  writeHandOver(workspaceId: string, handOver: HandOver): Promise<void>;
  deleteHandOver(workspaceId: string): Promise<void>;
  /** The change of owner two operators agreed to and that waits for its days (AIV-P2-205); null when there is none. */
  readOwnerChange(workspaceId: string): Promise<OwnerChange | null>;
  writeOwnerChange(workspaceId: string, change: OwnerChange): Promise<void>;
  /** True when a row was there to delete. */
  deleteOwnerChange(workspaceId: string): Promise<boolean>;
  /**
   * Sets app.job_scope, app.job_ids, app.client_ids and app.job_hidden_ids for this transaction only (ADR-005 point
   * 6): `granted` with the reach's jobs and clients, or `all` for null. `people` also sets `app.person_scope` to
   * `jobs`, for a recruiter in a group: applications and people follow the jobs they see (ADR-029 point 11).
   */
  setJobScope(reach: Pick<Reach, 'jobIds' | 'clientIds' | 'hiddenJobIds'> | null, people?: boolean): Promise<void>;
  /** Appends an audit entry in this transaction, by a user of this workspace. */
  audit(workspaceId: string, actorUserId: string, entry: NewEntry): Promise<void>;
  /** Appends an operator's action in this transaction: to the workspace's log as `operator`, and to the platform log. */
  operatorAudit(
    workspaceId: string,
    operatorId: string,
    entry: NewEntry & { action: PlatformAction },
    inWorkspaceOnly?: Record<string, boolean>,
  ): Promise<void>;
  /** Appends to the platform log alone, in this transaction: a member's step that ends what operators began. */
  platformAudit(entry: NewPlatformEntry): Promise<void>;
} & GroupStore &
  JoinStore;

export type Ports<Tx = unknown> = {
  /** Runs `work` in one transaction scoped to `workspaceId` (row-level security, ADR-005). */
  inWorkspace<T>(workspaceId: string, work: (store: WorkspaceStore, tx: Tx) => Promise<T>): Promise<T>;
  newId(): string;
  now(): Date;
};

export type CreateWorkspaceInput = {
  name: string;
  company: string;
  // shortcut: unchecked here, the web form validates it; the job-types catalogue (AIV-P1-004) owns the values.
  hiringFocus: string;
  /** Only with focus `other`, at most 200 characters (the table refuses more); the web form drops it for any other focus. */
  hiringFocusOther?: string | null;
  synthetic?: boolean;
  /**
   * A sign-up while the pilot needs approval (AIV-P2-039): the workspace starts `pending_approval` and takes no new
   * work until an operator approves it. The seed and tests leave it out: active at once.
   */
  needsApproval?: boolean;
  /** The signed-in user, from the request context; becomes the workspace's owner (ADR-029 point 10). */
  creatorUserId: string;
};

export type ChangeRoleInput = { workspaceId: string; actorUserId: string; targetUserId: string; role: Role };

export function workspacesUseCases<Tx>({ inWorkspace, newId, now }: Ports<Tx>) {
  return {
    createWorkspace(input: CreateWorkspaceInput): Promise<Workspace> {
      const id = newId();
      return inWorkspace(id, async (store) => {
        const { creatorUserId, synthetic = false, needsApproval = false, ...fields } = input;
        const status = needsApproval ? 'pending_approval' : 'active';
        // Every workspace starts as an in-house team; its owner or an admin makes it an agency with setWorkspaceType.
        const workspace = await store.insertWorkspace({
          id,
          type: 'in_house',
          hiringFocusOther: null,
          ...fields,
          synthetic,
          status,
        });
        await store.insertMember({ workspaceId: id, userId: creatorUserId, role: 'owner', status: 'active' });
        // The creator lands in the new workspace (AIV-P0-010).
        await store.setActiveWorkspace(creatorUserId, id);
        await store.audit(id, creatorUserId, { action: 'workspace.created', subject: { type: 'workspace', id } });
        return workspace;
      });
    },

    async getMembership(userId: string, workspaceId: string): Promise<Member | null> {
      const found = await inWorkspace(workspaceId, (store) => store.findMember(workspaceId, userId));
      // Invited and removed members get null, so a caller's `!= null` check is a safe authorisation check.
      return found?.status === 'active' ? found : null;
    },

    /**
     * `takesPlace` runs in the change's transaction, before the role is written, when a hiring owner or interviewer
     * becomes an admin or recruiter, who use a place (ADR-029 point 12): the app claims the members limit there and
     * throws to refuse the change.
     */
    changeRole(
      { workspaceId, actorUserId, targetUserId, role }: ChangeRoleInput,
      takesPlace?: (ctx: WorkspaceContext<Tx>) => Promise<void>,
    ): Promise<void> {
      return inWorkspace(workspaceId, async (store, tx) => {
        const members = await store.lockMembers(workspaceId);
        assertCanChangeRole(members, actorUserId, targetUserId, role);
        if (role !== 'admin') await assertUndoKept(store, workspaceId, members, targetUserId, now());
        const roleOf = (userId: string) => members.find((m) => m.userId === userId)?.role;
        const [actor, before] = [roleOf(actorUserId), roleOf(targetUserId)];
        if (takesPlace && actor && before && recruits(role) && !recruits(before)) {
          const workspace = await store.shareWorkspace(workspaceId);
          if (workspace)
            await takesPlace({ userId: actorUserId, workspaceId, role: actor, status: workspace.status, tx });
        }
        await store.updateRole(workspaceId, targetUserId, role);
        if (role !== 'admin') {
          await endRequestTo(store, workspaceId, actorUserId, targetUserId);
          await endOwnerChange(store, workspaceId, 'people_changed', targetUserId);
        }
        // Admins and recruiters see every job, so their grants go; a job-scoped role starts with none.
        const revoked = JOB_SCOPED_ROLES.includes(role) ? [] : await store.deleteGrantsOf(workspaceId, targetUserId);
        for (const grant of revoked)
          await store.audit(workspaceId, actorUserId, {
            action: 'job_access.revoked',
            subject: { type: 'member', id: targetUserId },
            before: { grantId: grant.id, jobId: grant.jobId, clientId: grant.clientId },
          });
        await store.audit(workspaceId, actorUserId, {
          action: 'member.role_changed',
          subject: { type: 'member', id: targetUserId },
          before: { role: before ?? null },
          after: { role },
        });
      });
    },
  };
}
