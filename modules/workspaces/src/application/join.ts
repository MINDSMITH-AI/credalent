import {
  companyDomain,
  joinRequestExpiry,
  type JoinOffer,
  type JoinRequest,
  type JoinRequestStatus,
} from '../domain/join.ts';
import { ForbiddenError, type Action } from '../domain/permissions.ts';
import { onTeam, WorkspaceError, type Role } from '../domain/workspace.ts';
import type { WorkspaceContext } from './context.ts';
import { admit, checkedAccess, endJoinRequests, type JobAccess } from './invitations.ts';
import type { WorkspaceStore } from './workspaces.ts';

/** Asking to join, over one workspace-scoped transaction (AIV-P2-218). Every method filters by `workspaceId`. */
export type JoinStore = {
  /** The domain whose people may ask; null while asking is off. `hold` keeps it from being turned off until commit. */
  readJoinDomain(workspaceId: string, hold?: boolean): Promise<string | null>;
  /** False, with nothing written, when asking is on already. */
  insertJoinDomain(workspaceId: string, domain: string, by: string): Promise<boolean>;
  /** False when asking was off already. */
  deleteJoinDomain(workspaceId: string): Promise<boolean>;
  /** Requests waiting at `now`, oldest first; only `userId`'s when given. */
  listJoinRequests(workspaceId: string, now: Date, userId?: string): Promise<JoinRequest[]>;
  /** Stores an open request, or renews the person's lapsed one; its id, or null when one is still waiting. */
  insertJoinRequest(workspaceId: string, request: JoinRequest): Promise<string | null>;
  /** Answers a request that still waits at `at`; who asked, or null when there is no such one. */
  answerJoinRequest(
    workspaceId: string,
    requestId: string,
    answer: { status: Exclude<JoinRequestStatus, 'open' | 'ended'>; by: string; at: Date },
  ): Promise<string | null>;
  /** Ends the requests waiting at `at`, only `userId`'s when given; those that ended. A lapsed one is left as it is. */
  endJoinRequests(
    workspaceId: string,
    by: string,
    at: Date,
    userId?: string,
  ): Promise<{ id: string; userId: string }[]>;
};

/** The signed-in person asking: `email` is their verified one from the identity module, never input. */
export type JoinAsker = { userId: string; email: string };

export type JoinPorts<Tx> = {
  storeFor(tx: Tx): WorkspaceStore;
  inWorkspace<T>(workspaceId: string, work: (store: WorkspaceStore) => Promise<T>): Promise<T>;
  /** The named read (ADR-005 point 4): ids of the workspaces that turned asking on for this domain, nothing else. */
  openTo(domain: string): Promise<string[]>;
  newId(): string;
  now(): Date;
  authorize(ctx: WorkspaceContext<Tx>, action: Action): Promise<void>;
};

type RequestAction = 'join_request.asked' | 'join_request.accepted' | 'join_request.declined';
/** A request as the owner and admins see it; `before`: this person was on the team and was removed. */
export type WaitingRequest = JoinRequest & { before: boolean };
/** A request's audit entry: opaque ids and a role, never an email, a name or the domain. */
const entryOf = (action: RequestAction, id: string) => ({ action, subject: { type: 'join_request', id } });

/** "Let colleagues join by themselves" (AIV-P2-218). Nobody is a member until the owner or an admin says yes. */
export function joinUseCases<Tx>({ storeFor, inWorkspace, openTo, newId, now, authorize }: JoinPorts<Tx>) {
  return {
    /** The owner and admins: the domain asking is on for (null: off), and the requests waiting, oldest first. */
    async getJoin(ctx: WorkspaceContext<Tx>): Promise<{ domain: string | null; requests: WaitingRequest[] }> {
      await authorize(ctx, 'member.invite');
      const store = storeFor(ctx.tx);
      const members = new Map((await store.listMembers(ctx.workspaceId)).map((m) => [m.userId, m]));
      const requests = await store.listJoinRequests(ctx.workspaceId, now());
      return {
        domain: await store.readJoinDomain(ctx.workspaceId),
        // Someone on the team has nothing left to answer.
        requests: requests.flatMap((request) => {
          const member = members.get(request.userId);
          return member && onTeam(member) ? [] : [{ ...request, before: member?.status === 'removed' }];
        }),
      };
    },

    /**
     * The owner and admins. `email` is the caller's own verified one, from the identity module: only its domain is
     * used. Throws `join_public_domain` for a public email provider. On already: nothing changes.
     */
    async turnOnJoin(ctx: WorkspaceContext<Tx>, email: string): Promise<void> {
      await authorize(ctx, 'member.invite');
      const domain = companyDomain(email);
      if (!domain) throw new WorkspaceError('join_public_domain');
      const store = storeFor(ctx.tx);
      if (!(await store.insertJoinDomain(ctx.workspaceId, domain, ctx.userId))) return;
      // The domain stays out: beside the actor it would be a person's (the ticket's "No personal data leaks").
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'join.turned_on',
        subject: { type: 'workspace', id: ctx.workspaceId },
      });
    },

    /** The owner and admins. The offer goes and every request waiting ends, each audited. Off already: nothing changes. */
    async turnOffJoin(ctx: WorkspaceContext<Tx>): Promise<void> {
      await authorize(ctx, 'member.invite');
      const store = storeFor(ctx.tx);
      // First: it waits for a request being asked, which the next statement then ends.
      if (!(await store.deleteJoinDomain(ctx.workspaceId))) return;
      await endJoinRequests(store, ctx.workspaceId, ctx.userId, now());
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'join.turned_off',
        subject: { type: 'workspace', id: ctx.workspaceId },
      });
    },

    /**
     * The owner and admins: yes. In the caller's transaction the person becomes an active member with `role` (never
     * owner) and its jobs, under the rules of an invitation; audited last. The caller claims the place and checks the
     * jobs are the workspace's. Throws `join_request_invalid` for a request that was answered, ended, lapsed or is
     * another workspace's, `already_member` for someone on the team (a paused person is never brought back), and
     * `jobs_required`, `jobs_not_allowed` or `client_not_found`. `emailOf` reads the person's address from identity,
     * which this module cannot: their invitations to this workspace are taken back, so they hold one place, not two.
     * shortcut: at the limit, a person whose own invitation holds the last place is refused until it is taken back;
     * leave that invitation out of the claim if admins hit it.
     */
    async acceptJoinRequest(
      ctx: WorkspaceContext<Tx>,
      requestId: string,
      { role, ...wanted }: JobAccess & { role: Role },
      emailOf: (userId: string) => Promise<string | null>,
    ): Promise<void> {
      await authorize(ctx, 'member.invite');
      // SAFETY: nobody is added as the owner (ADR-029 point 10).
      if (role === 'owner') throw new ForbiddenError();
      const store = storeFor(ctx.tx);
      const access = await checkedAccess(store, ctx.workspaceId, role, wanted);
      const at = now();
      const userId = (await store.listJoinRequests(ctx.workspaceId, at)).find((r) => r.id === requestId)?.userId;
      if (!userId) throw new WorkspaceError('join_request_invalid');
      // SAFETY: held before the request and the member are read again, as an acceptance holds it: of a yes and an
      // accepted invitation at the same moment, the second finds the first's member and changes nothing.
      await store.lockPerson(ctx.workspaceId, userId);
      const member = await store.findMember(ctx.workspaceId, userId);
      if (member && onTeam(member)) throw new WorkspaceError('already_member');
      const answer = { status: 'accepted', by: ctx.userId, at } as const;
      if (!(await store.answerJoinRequest(ctx.workspaceId, requestId, answer)))
        throw new WorkspaceError('join_request_invalid');
      const grants = await admit(store, ctx.workspaceId, { userId, role, title: null, ...access }, ctx.userId, newId);
      const email = (await emailOf(userId))?.trim().toLowerCase();
      const own = (await store.listInvitations(ctx.workspaceId)).filter((i) => i.email === email);
      // SAFETY: a group they were invited into still narrows them: without it a recruiter would join seeing every job
      // (AIV-P2-216). Before the invitations are closed: deleting a group takes the group first, then its invitations.
      for (const { groupId } of own)
        if (groupId && (await store.addGroupMember(ctx.workspaceId, groupId, userId)))
          await store.audit(ctx.workspaceId, ctx.userId, {
            action: 'group.member_added',
            subject: { type: 'group', id: groupId },
            after: { userId },
          });
      for (const invitation of own)
        if (await store.closeInvitation(ctx.workspaceId, invitation.id, 'revokedAt', at))
          await store.audit(ctx.workspaceId, ctx.userId, {
            action: 'invitation.revoked',
            subject: { type: 'invitation', id: invitation.id },
          });
      await store.audit(ctx.workspaceId, ctx.userId, {
        ...entryOf('join_request.accepted', requestId),
        after: { userId, role, grants },
      });
    },

    /** The owner and admins: no. Nobody joins; the person may ask again. Throws `join_request_invalid` as above. */
    async declineJoinRequest(ctx: WorkspaceContext<Tx>, requestId: string): Promise<void> {
      await authorize(ctx, 'member.invite');
      const store = storeFor(ctx.tx);
      const answer = { status: 'declined', by: ctx.userId, at: now() } as const;
      const userId = await store.answerJoinRequest(ctx.workspaceId, requestId, answer);
      if (!userId) throw new WorkspaceError('join_request_invalid');
      const entry = entryOf('join_request.declined', requestId);
      await store.audit(ctx.workspaceId, ctx.userId, { ...entry, after: { userId } });
    },

    /**
     * The workspaces this person may ask to join: active, asking turned on for their own domain, and not one they are
     * on the team of (paused included). Empty for anyone else, which says nothing about who uses Credalent.
     */
    async joinOffers({ userId, email }: JoinAsker): Promise<JoinOffer[]> {
      const domain = companyDomain(email);
      const offers: JoinOffer[] = [];
      // One after the other: a pooled connection each.
      for (const workspaceId of domain ? await openTo(domain) : []) {
        const offer = await inWorkspace(workspaceId, async (store) => {
          const workspace = await store.findWorkspace(workspaceId);
          const member = await store.findMember(workspaceId, userId);
          if (workspace?.status !== 'active' || (member && onTeam(member))) return null;
          const waiting = (await store.listJoinRequests(workspaceId, now(), userId)).length > 0;
          return { workspaceId, name: workspace.name, waiting };
        });
        if (offer) offers.push(offer);
      }
      return offers;
    },

    /**
     * The person asks one of the workspaces they are offered. It stores a request for 30 days and nothing else: they
     * are not a member. Every refusal but a second request is the one `join_not_offered`, so none says why:
     * an unknown workspace, another domain's, one with asking off or not active, or one they are on the team of.
     * Throws `join_already_asked` while their request waits.
     */
    async askToJoin({ userId, email }: JoinAsker, workspaceId: string): Promise<void> {
      const domain = companyDomain(email);
      // SAFETY: the posted id is opened only when it is one of the workspaces their own domain is offered.
      if (!domain || !(await openTo(domain)).includes(workspaceId)) throw new WorkspaceError('join_not_offered');
      await inWorkspace(workspaceId, async (store) => {
        const workspace = await store.shareWorkspace(workspaceId);
        const member = await store.findMember(workspaceId, userId);
        // SAFETY: asked again under a lock: asking may have been turned off, or moved to another domain, since.
        const open = (await store.readJoinDomain(workspaceId, true)) === domain;
        if (!open || workspace?.status !== 'active' || (member && onTeam(member)))
          throw new WorkspaceError('join_not_offered');
        const at = now();
        const request = { id: newId(), userId, askedAt: at, expiresAt: joinRequestExpiry(at) };
        const id = await store.insertJoinRequest(workspaceId, request);
        if (!id) throw new WorkspaceError('join_already_asked');
        await store.audit(workspaceId, userId, entryOf('join_request.asked', id));
      });
    },
  };
}
