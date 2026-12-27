import {
  ForbiddenError,
  isAdmin,
  JOB_SCOPED_ROLES,
  ownerGrantChange,
  type Action,
  type JobResource,
} from '../domain/permissions.ts';
import { onTeam, WorkspaceError, type Client, type JobGrant, type WorkspaceType } from '../domain/workspace.ts';
import type { WorkspaceContext } from './context.ts';
import type { WorkspaceStore } from './workspaces.ts';

/**
 * One member's access to one job, or to all of one client's jobs. Ids are uuids; the server action validates them
 * with zod (AGENTS.md 3.7). shortcut: a job id is not checked against the jobs module, which does not exist yet; check
 * it through the jobs contract once AIV-P1-005 ships.
 */
export type GrantJobAccessInput = { userId: string } & (
  { jobId: string; clientId?: never } | { clientId: string; jobId?: never }
);

/** A job's hiring owner changing from `previousOwnerId` to `ownerId` (null: none). */
export type SetJobOwnerInput = {
  jobId: string;
  previousOwnerId: string | null;
  ownerId: string | null;
  /** Why the owner changed; carried into the grant and revoke audit entries (AIV-P1-097). */
  reason?: string;
};

export type ClientsPorts<Tx> = {
  storeFor(tx: Tx): WorkspaceStore;
  newId(): string;
  authorize(ctx: WorkspaceContext<Tx>, action: Action, resource?: JobResource): Promise<void>;
  /** As the invitations' port: the jobs a recruiter in a group can see. */
  visibleJobs?(ctx: WorkspaceContext<Tx>): Promise<JobResource[]>;
};

/** Whether the caller reaches the client: anyone but a recruiter in a group whose groups do not hold it. */
const reaches = <Tx>(ctx: WorkspaceContext<Tx>, clientId: string) =>
  !ctx.reach || ctx.reach.clientIds.includes(clientId);

const target = (g: JobGrant) => ({ grantId: g.id, jobId: g.jobId, clientId: g.clientId });

const clientName = (name: string) => {
  const trimmed = name.trim();
  if (!trimmed) throw new WorkspaceError('client_name');
  return trimmed;
};

/** Workspace type, agency clients and job grants (AIV-P0-906, ADR-005 point 6). Every write is audited last. */
export function clientsUseCases<Tx>({ storeFor, newId, authorize, visibleJobs }: ClientsPorts<Tx>) {
  return {
    /** Admins only. An agency with clients that are not archived cannot become an in-house team. */
    async setWorkspaceType(ctx: WorkspaceContext<Tx>, type: WorkspaceType): Promise<void> {
      await authorize(ctx, 'workspace.settings');
      const store = storeFor(ctx.tx);
      const workspace = await store.lockWorkspace(ctx.workspaceId);
      if (!workspace || workspace.type === type) return;
      if (type === 'in_house' && (await store.countClients(ctx.workspaceId)) > 0)
        throw new WorkspaceError('has_clients');
      // An agency's groups hold clients, never jobs (AIV-P2-214): the jobs leave their groups first.
      if (type === 'agency' && (await store.listGroups(ctx.workspaceId)).some((g) => g.jobIds.length > 0))
        throw new WorkspaceError('has_group_jobs');
      await store.updateType(ctx.workspaceId, type);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'workspace.type_changed',
        subject: { type: 'workspace', id: ctx.workspaceId },
        before: { type: workspace.type },
        after: { type },
      });
    },

    /**
     * The name of the client of a job the caller can see (AIV-P1-668): `job.view` on that job, so a job-scoped role needs
     * its grant, and an id of another workspace finds nothing under row-level security. For the listing's client-name guard.
     */
    async clientName(ctx: WorkspaceContext<Tx>, job: JobResource): Promise<string | null> {
      if (!job.clientId) return null;
      await authorize(ctx, 'job.view', job);
      return (await storeFor(ctx.tx).findClient(ctx.workspaceId, job.clientId))?.name ?? null;
    },

    /**
     * A recruiter in a group lists only their groups' clients, and the client of any other job they see, such as one
     * an admin gave them (ADR-029 point 11).
     */
    async listClients(ctx: WorkspaceContext<Tx>): Promise<Client[]> {
      await authorize(ctx, 'client.manage');
      const clients = await storeFor(ctx.tx).listClients(ctx.workspaceId);
      if (!ctx.reach) return clients;
      const ofJobs = new Set((await visibleJobs?.(ctx))?.map((job) => job.clientId));
      return clients.filter((c) => reaches(ctx, c.id) || ofJobs.has(c.id));
    },

    /** Admins and recruiters of an agency. Names are unique in the workspace whatever their case. */
    async addClient(ctx: WorkspaceContext<Tx>, name: string): Promise<Client> {
      await authorize(ctx, 'client.manage');
      // A new client is in no group, so a recruiter in one could not see what they added: an admin adds it.
      if (ctx.reach) throw new ForbiddenError();
      const store = storeFor(ctx.tx);
      if ((await store.lockWorkspace(ctx.workspaceId))?.type !== 'agency') throw new WorkspaceError('not_agency');
      const client = await store.insertClient(ctx.workspaceId, { id: newId(), name: clientName(name) });
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'client.added',
        subject: { type: 'client', id: client.id },
      });
      return client;
    },

    async renameClient(ctx: WorkspaceContext<Tx>, clientId: string, name: string): Promise<void> {
      await authorize(ctx, 'client.manage');
      if (!reaches(ctx, clientId)) throw new WorkspaceError('client_not_found');
      const store = storeFor(ctx.tx);
      if (!(await store.renameClient(ctx.workspaceId, clientId, clientName(name))))
        throw new WorkspaceError('client_not_found');
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'client.renamed',
        subject: { type: 'client', id: clientId },
      });
    },

    // shortcut: archiving keeps the client's grants, so its old jobs stay open to those members; revoke them here
    // once jobs can be closed with their client (AIV-P1-005).
    async archiveClient(ctx: WorkspaceContext<Tx>, clientId: string): Promise<void> {
      await authorize(ctx, 'client.manage');
      if (!reaches(ctx, clientId)) throw new WorkspaceError('client_not_found');
      const store = storeFor(ctx.tx);
      if (!(await store.archiveClient(ctx.workspaceId, clientId))) throw new WorkspaceError('client_not_found');
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'client.archived',
        subject: { type: 'client', id: clientId },
      });
    },

    /** Admins only; the member must be a hiring owner or interviewer on the team. Granting twice changes nothing. */
    async grantJobAccess(ctx: WorkspaceContext<Tx>, input: GrantJobAccessInput): Promise<void> {
      await authorize(ctx, 'job_access.manage');
      const store = storeFor(ctx.tx);
      // Locks the members in changeRole's order, so a concurrent change to recruiter cannot keep this grant.
      const member = (await store.lockMembers(ctx.workspaceId)).find((m) => m.userId === input.userId && onTeam(m));
      if (!member) throw new WorkspaceError('not_found');
      if (!JOB_SCOPED_ROLES.includes(member.role)) throw new WorkspaceError('grant_role');
      // An archived client takes no new grants.
      if (input.clientId) {
        const client = await store.findClient(ctx.workspaceId, input.clientId);
        if (!client || client.archivedAt) throw new WorkspaceError('client_not_found');
      }
      const grant = await store.insertGrant(ctx.workspaceId, {
        id: newId(),
        userId: input.userId,
        jobId: input.jobId ?? null,
        clientId: input.clientId ?? null,
        grantedBy: ctx.userId,
      });
      if (!grant) return;
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'job_access.granted',
        subject: { type: 'member', id: grant.userId },
        after: target(grant),
      });
    },

    /**
     * Admins and recruiters, as part of saving the job (AIV-P1-056): the new hiring owner must be an active hiring owner
     * or an active admin (`owner_role`; an admin names themselves to record decisions, AIV-P1-165). A hiring owner gets a
     * grant on the job; an admin needs none, as they see every job. The previous one, if a hiring owner, loses their grant
     * on that job (also one an admin made by hand: the ticket's rule). Interviewers' grants are never touched here. Both
     * audited, last.
     * shortcut: the job id is trusted; only the jobs module calls this, for the job it is saving (architecture rule
     * `job-owner-from-jobs`); check it through a jobs port if another caller ever needs it.
     */
    async setJobOwner(ctx: WorkspaceContext<Tx>, input: SetJobOwnerInput): Promise<void> {
      await authorize(ctx, 'job.assign_owner');
      const store = storeFor(ctx.tx);
      const { grant, revoke } = ownerGrantChange(input.previousOwnerId, input.ownerId);
      if (!grant && !revoke) return;
      // Locks the members in changeRole's order, so a concurrent role change cannot slip between check and write.
      const members = await store.lockMembers(ctx.workspaceId);
      const roleOf = (userId: string) => members.find((m) => m.userId === userId && m.status === 'active')?.role;
      const grantRole = grant && roleOf(grant);
      if (grant && !(grantRole && (grantRole === 'hiring_owner' || isAdmin(grantRole))))
        throw new WorkspaceError('owner_role');
      const removed =
        revoke && members.some((m) => m.userId === revoke && m.role === 'hiring_owner')
          ? await store.deleteJobGrant(ctx.workspaceId, revoke, input.jobId)
          : null;
      const added =
        grant &&
        grantRole === 'hiring_owner' &&
        (await store.insertGrant(ctx.workspaceId, {
          id: newId(),
          userId: grant,
          jobId: input.jobId,
          clientId: null,
          grantedBy: ctx.userId,
        }));
      if (removed)
        await store.audit(ctx.workspaceId, ctx.userId, {
          action: 'job_access.revoked',
          subject: { type: 'member', id: removed.userId },
          ...(input.reason && { note: input.reason }),
          before: target(removed),
        });
      if (added)
        await store.audit(ctx.workspaceId, ctx.userId, {
          action: 'job_access.granted',
          subject: { type: 'member', id: added.userId },
          ...(input.reason && { note: input.reason }),
          after: target(added),
        });
    },

    /** Whoever sets a job's owner: holds the members until commit, before the job's own row (`changeHiringOwner`). */
    async holdMembers(ctx: WorkspaceContext<Tx>): Promise<void> {
      await authorize(ctx, 'job.assign_owner');
      await storeFor(ctx.tx).lockMembers(ctx.workspaceId);
    },

    /** Admins only. Takes effect on the member's next request, which reloads their grants. */
    async revokeJobAccess(ctx: WorkspaceContext<Tx>, grantId: string): Promise<void> {
      await authorize(ctx, 'job_access.manage');
      const store = storeFor(ctx.tx);
      const grant = await store.deleteGrant(ctx.workspaceId, grantId);
      if (!grant) return;
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'job_access.revoked',
        subject: { type: 'member', id: grant.userId },
        before: target(grant),
      });
    },

    /**
     * The jobs a recruiter in a group can see, for a module that holds only job ids (ADR-029 point 11); null for
     * anyone else, whom a group does not narrow. None where the app does not wire the jobs read.
     */
    async jobsInReach(ctx: WorkspaceContext<Tx>): Promise<JobResource[] | null> {
      return ctx.reach ? ((await visibleJobs?.(ctx)) ?? []) : null;
    },

    /** Every grant in the workspace, for admins and recruiters; never a recruiter in a group, whom it would tell of jobs outside it. */
    async listJobGrants(ctx: WorkspaceContext<Tx>): Promise<JobGrant[]> {
      await authorize(ctx, 'job_access.view');
      if (ctx.reach) throw new ForbiddenError();
      return storeFor(ctx.tx).listGrants(ctx.workspaceId);
    },
  };
}
