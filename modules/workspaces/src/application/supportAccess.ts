import type { Actor, AuditContract, NewEntry, PlatformAction } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import {
  asOf,
  hoursFrom,
  isOpen,
  SupportAccessError,
  supportReasonSchema,
  type SupportAccess,
  type SupportSection,
} from '../domain/supportAccess.ts';
import type { WorkspaceContext } from '../contracts/index.ts';
import type { WorkspaceStatus } from '../domain/workspace.ts';
import { ForbiddenError, isAdmin, type Action } from '../domain/permissions.ts';

export type SupportAccessStore = {
  insert(access: SupportAccess): Promise<void>;
  /** The workspace's newest request, whatever its state. `hold` keeps it from changing until the transaction ends. */
  latest(workspaceId: string, hold?: 'share'): Promise<SupportAccess | null>;
  find(workspaceId: string, id: string): Promise<SupportAccess | null>;
  /** Writes `change` only while the row is still `from`; whether it did. */
  move(access: SupportAccess, from: SupportAccess['status'], change: Partial<SupportAccess>): Promise<boolean>;
};

/** What happens beside a step, in its own transaction: the app tells the admins (notifications and email). */
export type SupportAccessHooks = {
  asked?(tx: Tx, access: SupportAccess, adminUserIds: string[]): Promise<void>;
  /** It no longer waits for the admins: answered, taken back or lapsed. */
  closed?(tx: Tx, access: SupportAccess): Promise<void>;
};

export type SupportAccessPorts = {
  inWorkspace<T>(
    workspaceId: string,
    work: (
      reads: {
        store: SupportAccessStore;
        status: WorkspaceStatus | null;
        adminIds(): Promise<string[]>;
      },
      tx: Tx,
    ) => Promise<T>,
  ): Promise<T>;
  storeFor(tx: Tx): SupportAccessStore;
  audit: AuditContract;
  authorize(ctx: WorkspaceContext, action: Action): Promise<void>;
  /** Whether the person is on Credalent's operator team: they never answer (ADR-030 point 2). */
  isOperator(userId: string, tx: Tx): Promise<boolean>;
  hooks: SupportAccessHooks;
  newId(): string;
  now(): Date;
};

type SupportAction = Extract<PlatformAction, `support_access.${string}`>;

export function supportAccessUseCases(ports: SupportAccessPorts) {
  const { audit, hooks, now } = ports;

  /** Both logs, as the last statements of the step's transaction (AGENTS.md 3.6): ids, and the reason as the note. */
  async function record(tx: Tx, access: SupportAccess, action: SupportAction, actor: Actor, after?: NewEntry['after']) {
    const entry = {
      action,
      subject: { type: 'workspace', id: access.workspaceId },
      note: access.reason,
      ...(after && { after }),
    } satisfies NewEntry;
    await audit.record({ tx, workspaceId: access.workspaceId, actor }, entry);
    // The platform log always names a person: for the clock's steps, the operator who asked.
    await audit.recordPlatform({ actorId: 'id' in actor ? actor.id : access.operatorId, ...entry }, tx);
  }

  /** Writes down an end the clock brought, once: the move is conditional, so a second caller records nothing. */
  async function settle(workspaceId: string): Promise<SupportAccess | null> {
    return ports.inWorkspace(workspaceId, async ({ store }, tx) => {
      const found = await store.latest(workspaceId);
      if (!found) return null;
      const access = asOf(found, now());
      if (access.status === found.status) return found;
      const change = { status: access.status, ...(access.status === 'ended' && { endedAt: found.expiresAt }) };
      if (!(await store.move(found, found.status, change))) return access;
      if (access.status === 'lapsed') await hooks.closed?.(tx, access);
      await record(tx, access, access.status === 'lapsed' ? 'support_access.lapsed' : 'support_access.expired', {
        type: 'system',
      });
      return access;
    });
  }

  /** The request an admin answers or ends, in their own workspace: any other workspace's id is not found. */
  async function own(ctx: WorkspaceContext, id: string) {
    const found = await ports.storeFor(ctx.tx).find(ctx.workspaceId, id);
    if (!found) throw new SupportAccessError('not_found');
    return found;
  }

  async function answer(ctx: WorkspaceContext, id: string, status: 'approved' | 'refused') {
    const found = await own(ctx, id);
    // An operator never answers, neither the one who asked nor another, also as this workspace's admin.
    if (found.operatorId === ctx.userId || (await ports.isOperator(ctx.userId, ctx.tx)))
      throw new SupportAccessError('operator_cannot_answer');
    const at = now();
    if (found.status !== 'requested' || !isOpen(found, at)) throw new SupportAccessError('not_open');
    const change = {
      status,
      answeredBy: ctx.userId,
      answeredAt: at,
      ...(status === 'approved' && { expiresAt: hoursFrom(at) }),
    };
    if (!(await ports.storeFor(ctx.tx).move(found, 'requested', change))) throw new SupportAccessError('not_open');
    await hooks.closed?.(ctx.tx, found);
    await record(ctx.tx, found, `support_access.${status}`, { type: 'user', id: ctx.userId });
  }

  return {
    console: {
      /**
       * An operator asks the workspace's admins. Callers check `platformOperator('workspace.look_inside')` and take the
       * operator's id from the session.
       */
      async askAccess(input: {
        operatorId: string;
        workspaceId: string;
        reason: string;
        supportRequestId?: string | undefined;
      }): Promise<SupportAccess> {
        const reason = supportReasonSchema.safeParse(input.reason);
        if (!reason.success) throw new SupportAccessError('reason_required');
        // First, in a transaction of its own: what the clock ended must not count as open.
        await settle(input.workspaceId);
        return ports.inWorkspace(input.workspaceId, async ({ store, status, adminIds }, tx) => {
          if (!status) throw new SupportAccessError('not_found');
          // Only an active workspace's admin can approve: a suspended one is read-only, a waiting one sees no app.
          if (status !== 'active') throw new SupportAccessError('not_available');
          const at = now();
          const latest = await store.latest(input.workspaceId);
          if (latest && isOpen(latest, at)) throw new SupportAccessError('already_open');
          // Only an admin can approve: with none, the request would reach nobody (AIV-P2-237).
          const admins = await adminIds();
          // SAFETY: mutation check: removed this check -> "with no active admin" failed (supportAccess.test.ts)
          if (admins.length === 0) throw new SupportAccessError('no_admin');
          const access: SupportAccess = {
            id: ports.newId(),
            workspaceId: input.workspaceId,
            operatorId: input.operatorId,
            reason: reason.data,
            supportRequestId: input.supportRequestId ?? null,
            status: 'requested',
            requestedAt: at,
            expiresAt: hoursFrom(at),
            answeredBy: null,
            answeredAt: null,
            endedBy: null,
            endedAt: null,
          };
          await store.insert(access);
          await hooks.asked?.(tx, access, admins);
          await record(tx, access, 'support_access.requested', { type: 'operator', id: input.operatorId });
          return access;
        });
      },

      /** The operator who asked takes a waiting request back, or gives the grant up. */
      async takeBackAccess(input: { operatorId: string; workspaceId: string }): Promise<void> {
        await settle(input.workspaceId);
        await ports.inWorkspace(input.workspaceId, async ({ store }, tx) => {
          const found = await store.latest(input.workspaceId);
          const at = now();
          if (!found || !isOpen(found, at) || found.operatorId !== input.operatorId)
            throw new SupportAccessError('not_open');
          const change = { status: 'ended' as const, endedBy: input.operatorId, endedAt: at };
          if (!(await store.move(found, found.status, change))) throw new SupportAccessError('not_open');
          await hooks.closed?.(tx, found);
          await record(tx, found, 'support_access.withdrawn', { type: 'operator', id: input.operatorId });
        });
      },

      /**
       * Reads one part of the workspace's setup under the operator's own grant (ADR-030 point 6): checked, read and
       * audited in one transaction of the workspace, the audit entries last. Throws `not_open` without a grant of
       * theirs in force, and then nothing is read. Callers check `platformOperator('workspace.look_inside')` in the same
       * request, so a role taken away stops the next read.
       */
      async readUnderGrant<T>(
        input: { operatorId: string; workspaceId: string; section: SupportSection },
        read: (tx: Tx, grant: SupportAccess) => Promise<T>,
      ): Promise<T> {
        await settle(input.workspaceId);
        return ports.inWorkspace(input.workspaceId, async ({ store, status }, tx) => {
          // Its admins are locked out of a suspended workspace and cannot end a grant, so none reads there (AIV-P2-037).
          if (status !== 'active') throw new SupportAccessError('not_open');
          // Held: an admin's "End access now" waits for this read, never slips between the check and it.
          const grant = await store.latest(input.workspaceId, 'share');
          // Their own grant only: an operator never reads on a colleague's.
          if (grant?.status !== 'approved' || !isOpen(grant, now()) || grant.operatorId !== input.operatorId)
            throw new SupportAccessError('not_open');
          const value = await read(tx, grant);
          const actor = { type: 'operator', id: input.operatorId } as const;
          await record(tx, grant, 'support_access.read', actor, { section: input.section });
          return value;
        });
      },

      /** The workspace's newest request as it stands now, its admins and whether one may be asked: the console's panel. */
      async currentAccess(
        workspaceId: string,
      ): Promise<{ access: SupportAccess | null; adminUserIds: string[]; canAsk: boolean }> {
        const access = await settle(workspaceId);
        return ports.inWorkspace(workspaceId, async ({ status, adminIds }) => ({
          access,
          adminUserIds: await adminIds(),
          canAsk: status === 'active',
        }));
      },
    },

    /** Writes down what the clock ended: the worker's pass, so an end is audited when nobody is looking. */
    async sweep(workspaceId: string): Promise<void> {
      await settle(workspaceId);
    },

    member: {
      /** The end of the grant in force, for every member's banner; null when there is none. */
      async grantedUntil(ctx: WorkspaceContext): Promise<Date | null> {
        await ports.authorize(ctx, 'member.self');
        const found = await ports.storeFor(ctx.tx).latest(ctx.workspaceId);
        return found?.status === 'approved' && isOpen(found, now()) ? found.expiresAt : null;
      },

      /** The newest request, for the admins' page and card. */
      async view(ctx: WorkspaceContext): Promise<SupportAccess | null> {
        // Admins only, without the second factor an answer needs: reading it must not send them to sign in again.
        await ports.authorize(ctx, 'member.self');
        if (!isAdmin(ctx.role)) throw new ForbiddenError();
        const found = await ports.storeFor(ctx.tx).latest(ctx.workspaceId);
        return found && asOf(found, now());
      },

      async approve(ctx: WorkspaceContext, id: string): Promise<void> {
        await ports.authorize(ctx, 'support_access.approve');
        await answer(ctx, id, 'approved');
      },

      async refuse(ctx: WorkspaceContext, id: string): Promise<void> {
        await ports.authorize(ctx, 'support_access.stop');
        await answer(ctx, id, 'refused');
      },

      async end(ctx: WorkspaceContext, id: string): Promise<void> {
        await ports.authorize(ctx, 'support_access.stop');
        const found = await own(ctx, id);
        const at = now();
        if (found.status !== 'approved' || !isOpen(found, at)) throw new SupportAccessError('not_open');
        const change = { status: 'ended' as const, endedBy: ctx.userId, endedAt: at };
        if (!(await ports.storeFor(ctx.tx).move(found, 'approved', change))) throw new SupportAccessError('not_open');
        await record(ctx.tx, found, 'support_access.ended', { type: 'user', id: ctx.userId });
      },
    },
  };
}
