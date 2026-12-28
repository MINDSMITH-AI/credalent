import {
  adminOnly,
  allowedWhile,
  ForbiddenError,
  CANDIDATE_DATA_ACTIONS,
  JOB_SCOPED_ROLES,
  JOBS_IN_REACH,
  PERMISSIONS,
  SecondFactorRequiredError,
  WorkspacePausedError,
  type Action,
  type JobResource,
} from '../domain/permissions.ts';
import { grantReach, reachCovers, recruiterReach, type Reach } from '../domain/groups.ts';
import { withDefaults } from '../domain/settings.ts';
import type { Member, Role, Workspace, WorkspaceStatus, WorkspaceType } from '../domain/workspace.ts';
import type { WorkspaceStore } from './workspaces.ts';

/**
 * What every server action, route handler and worker job runs with: one workspace, its scoped transaction, and the
 * workspace's status read in that transaction (`authorize` refuses new work unless it is active, AIV-P2-037).
 */
export type WorkspaceContext<Tx> = {
  userId: string;
  workspaceId: string;
  role: Role;
  status: WorkspaceStatus;
  tx: Tx;
  /** Whether the session proved a second factor (AIV-P1-396); absent where no person's session is involved. */
  secondFactor?: boolean;
  /**
   * Set by `withWorkspace` for a recruiter in a group (ADR-029 point 11): the jobs they reach. Absent for everyone
   * else, a recruiter in no group included, who sees every job.
   */
  reach?: Reach;
};

/**
 * The jobs a member is narrowed to (ADR-005 point 6, ADR-029 point 11): a hiring owner's or interviewer's grants, a
 * recruiter's groups and per-job choices, or null for the owner, admins and a recruiter in no group, who see every job.
 */
export async function memberReach(
  store: Pick<WorkspaceStore, 'listGrants' | 'groupsOf' | 'listJobChoices'>,
  { workspaceId, userId, role }: Pick<Member, 'workspaceId' | 'userId' | 'role'>,
): Promise<Reach | null> {
  if (JOB_SCOPED_ROLES.includes(role)) return grantReach(await store.listGrants(workspaceId, userId));
  if (role !== 'recruiter') return null;
  const groups = await store.groupsOf(workspaceId, userId);
  return groups.length === 0 ? null : recruiterReach(groups, await store.listJobChoices(workspaceId, userId));
}

/**
 * The signed-in user, from the server-side session, and whether it proved a second factor (AIV-P1-396). The web app
 * always says; a caller with no sign-in of its own (a worker, a connector token) leaves it out.
 */
export type Session = { userId: string; secondFactor?: boolean };

/**
 * One of the signed-in user's active memberships, for the workspace switcher (AIV-P1-055), with whether ChatGPT and
 * Claude are on there (AIV-P1-227), so the MCP `list_workspaces` tool can say so, and its status, so the MCP guard can
 * say why a workspace waiting for approval answers nothing (AIV-P1-245), and whether it is synthetic, so an empty
 * workspace's My desk can point to the demo (AIV-P1-295).
 */
export type MyWorkspace = {
  id: string;
  name: string;
  type: WorkspaceType;
  status: WorkspaceStatus;
  role: Role;
  connectorEnabled: boolean;
  synthetic: boolean;
};

/** Where a workspace switch came from: the app's switcher, or ChatGPT or Claude (`switch_workspace`, AIV-P1-245). */
export type SwitchVia = 'app' | 'connector';

/** Whether one of the member's job grants covers the job or its client (`grantsCover`, read in `ctx.tx`). */
export type JobGrants<Tx> = {
  covers(ctx: WorkspaceContext<Tx>, resource: JobResource): Promise<boolean>;
};

/** The user's active workspace, held server-side (ADR-009): the session cookie holds only the user id. */
export type ActiveWorkspaces = {
  /** The pointer checked against the user's active memberships, moved when stale, in one transaction (pickActiveWorkspace). */
  resolve(userId: string): Promise<string | null>;
  /** The user's active (or paused) memberships, oldest first, through the named cross-workspace read (listOwnMemberships). */
  memberships(userId: string, status?: 'active' | 'paused'): Promise<{ workspaceId: string; role: Role }[]>;
};

export type ContextPorts<Tx> = {
  inWorkspace<T>(workspaceId: string, work: (store: WorkspaceStore, tx: Tx) => Promise<T>): Promise<T>;
  /** The store over a context's already-scoped transaction. */
  storeFor(tx: Tx): WorkspaceStore;
  grants: JobGrants<Tx>;
  active: ActiveWorkspaces;
};

export function contextUseCases<Tx>({ inWorkspace, storeFor, grants, active }: ContextPorts<Tx>) {
  return {
    /**
     * Runs `fn` in `workspaceId`'s scoped transaction, after checking in that same transaction that the user is an
     * active member. A user who is not (a forged id, a removed member) gets `ForbiddenError` and `fn` never runs.
     */
    withWorkspace<T>(session: Session, workspaceId: string, fn: (ctx: WorkspaceContext<Tx>) => Promise<T>): Promise<T> {
      return inWorkspace(workspaceId, async (store, tx) => {
        const member = await store.findMember(workspaceId, session.userId);
        if (member?.status !== 'active') throw new ForbiddenError();
        // Held until commit, so a suspension cannot land in the middle of this request's work.
        const workspace = await store.shareWorkspace(workspaceId);
        if (!workspace) throw new ForbiddenError();
        const reach = await memberReach(store, member);
        await store.setJobScope(reach, reach !== null && member.role === 'recruiter');
        return fn({
          userId: session.userId,
          workspaceId,
          role: member.role,
          status: workspace.status,
          tx,
          ...(session.secondFactor !== undefined && { secondFactor: session.secondFactor }),
          ...(reach && member.role === 'recruiter' && { reach }),
        });
      });
    },

    /** The context's workspace, read in its checked transaction. */
    getWorkspace: (ctx: WorkspaceContext<Tx>): Promise<Workspace | null> =>
      storeFor(ctx.tx).findWorkspace(ctx.workspaceId),

    /** The context's members, read in its transaction, so no second pooled connection is taken (AIV-P2-061). */
    listMembers: (ctx: WorkspaceContext<Tx>): Promise<Member[]> => storeFor(ctx.tx).listMembers(ctx.workspaceId),

    /**
     * Throws `ForbiddenError` unless the context's role, and for job-scoped roles a job grant, and for a recruiter in a
     * group that group's reach, allows `action`, and
     * `WorkspacePausedError` for everything while the workspace is suspended and for all but reads while it waits for
     * approval or was not approved, so every action that
     * authorises (every server entry point, AGENTS.md 1.3) inherits the suspension check. `ctx` must come from
     * `withWorkspace`, which loaded the role and status in its transaction.
     */
    async authorize(ctx: WorkspaceContext<Tx>, action: Action, resource?: JobResource): Promise<void> {
      const permission = PERMISSIONS[action];
      if (!(permission.roles as readonly Role[]).includes(ctx.role)) throw new ForbiddenError();
      // AIV-P1-396: an admin-only action from a session without a second factor is refused until the person signs in
      // again with one.
      if (ctx.secondFactor === false && adminOnly(action)) throw new SecondFactorRequiredError();
      if (!allowedWhile(ctx.status, action)) throw new WorkspacePausedError(ctx.status);
      if (ctx.reach) {
        // A recruiter in a group (ADR-029 point 11): a job named is checked whatever the action's scope, and a job
        // they "Can look" at takes reads only.
        if (resource && resource !== JOBS_IN_REACH) {
          if (!reachCovers(ctx.reach, resource)) throw new ForbiddenError();
          if (!('reads' in permission) && ctx.reach.lookJobIds.includes(resource.jobId)) throw new ForbiddenError();
          return;
        }
        // Fails closed with no job named: a job action unless the entry point says its reads are narrowed
        // (`JOBS_IN_REACH`), and every action on candidate data, whose candidate may be on a job outside their groups.
        const refused = permission.scope === 'job' ? !resource : CANDIDATE_DATA_ACTIONS.includes(action);
        if (refused) throw new ForbiddenError();
        return;
      }
      if (permission.scope === 'workspace' || !JOB_SCOPED_ROLES.includes(ctx.role)) return;
      // Fails closed: a job-scoped role with no job named is refused.
      if (!resource || !(await grants.covers(ctx, resource))) throw new ForbiddenError();
    },

    /**
     * Checked against the user's active memberships on every read (AIV-P2-060): a pointer to a workspace they no longer
     * belong to moves to their oldest other membership, or gives null (the no-workspace page) when they have none.
     */
    activeWorkspace: (userId: string): Promise<string | null> => active.resolve(userId),

    /**
     * The user's active memberships with each workspace's name and type, oldest first. The memberships come from the
     * named read keyed on the user; each name is read inside that workspace's own scope, never through a wider policy.
     */
    async listMyWorkspaces(userId: string): Promise<MyWorkspace[]> {
      const found = await Promise.all(
        (await active.memberships(userId)).map(({ workspaceId, role }) =>
          inWorkspace(workspaceId, async (store) => {
            const workspace = await store.findWorkspace(workspaceId);
            if (!workspace) return null;
            const { connectorEnabled } = withDefaults(await store.readSettings(workspaceId));
            const { id, name, type, status, synthetic } = workspace;
            return { id, name, type, status, role, connectorEnabled, synthetic };
          }),
        ),
      );
      return found.filter((w) => w !== null);
    },

    /**
     * The workspaces the user's access is paused in (AIV-P2-212), by name only, so they are told that and not that they
     * have none. Read as `listMyWorkspaces`; it opens nothing for them.
     */
    async listMyPausedWorkspaces(userId: string): Promise<{ id: string; name: string }[]> {
      const found = await Promise.all(
        (await active.memberships(userId, 'paused')).map(({ workspaceId }) =>
          inWorkspace(workspaceId, (store) => store.findWorkspace(workspaceId)),
        ),
      );
      return found.flatMap((w) => (w ? [{ id: w.id, name: w.name }] : []));
    },

    /**
     * Re-checks membership; a refused switch throws `ForbiddenError` and leaves the active workspace as it was. Audits
     * `workspace.switched` with where it came from (`via`) in the target workspace, last, in the pointer's transaction.
     */
    switchWorkspace(session: Session, workspaceId: string, via: SwitchVia = 'app'): Promise<void> {
      return inWorkspace(workspaceId, async (store) => {
        const member = await store.findMember(workspaceId, session.userId);
        if (member?.status !== 'active') throw new ForbiddenError();
        await store.setActiveWorkspace(session.userId, workspaceId);
        await store.audit(workspaceId, session.userId, {
          action: 'workspace.switched',
          subject: { type: 'workspace', id: workspaceId },
          after: { via },
        });
      });
    },
  };
}
