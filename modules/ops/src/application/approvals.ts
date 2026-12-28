import type { NewPlatformEntry } from '@credalent/audit';
import { ApprovalError, expiresAt, inputHash, type ApprovalRequest } from '../domain/approvals.ts';
import { teamRole, type Operator } from '../domain/operators.ts';
import { operatorMay, type OperatorAction } from '../domain/permissions.ts';

/** The approval requests, the team rows they are checked against and the platform audit write, in one transaction. */
export type ApprovalStore = {
  /** Null when an undecided request for the same action and input is already stored (the unique index). */
  insert(request: Omit<ApprovalRequest, 'id'> & { inputHash: string }): Promise<string | null>;
  /** Closes the undecided requests for this action and input whose 24 hours have passed, so a new one can be stored. */
  expire(action: OperatorAction, inputHash: string, now: Date): Promise<void>;
  /** The undecided request for this action and input, if one is stored. */
  openId(action: OperatorAction, inputHash: string): Promise<string | null>;
  /** Requests nobody has decided and that have not expired at `now`, oldest first. */
  waiting(now: Date): Promise<ApprovalRequest[]>;
  /** The request in any state, or null. */
  byId(id: string): Promise<ApprovalRequest | null>;
  /**
   * These people's team rows, locked `for share` in id order until the transaction ends: a pause, role change or removal
   * of either waits for the decision, and the decision sees one that committed first.
   */
  operatorsByUserIds(userIds: readonly string[]): Promise<Operator[]>;
  /**
   * The one guarded update: marks the request agreed and used only while it is undecided, unexpired at `now`, and for
   * exactly this action and input hash. False when it matched no row.
   */
  agree(guard: {
    id: string;
    decidedBy: string;
    action: OperatorAction;
    inputHash: string;
    now: Date;
  }): Promise<boolean>;
  /** Marks an undecided, unexpired request refused. False when it matched no row. */
  refuse(guard: { id: string; decidedBy: string; now: Date }): Promise<boolean>;
  /** Marks an undecided, unexpired request taken back by the person who asked it. False when it matched no row. */
  withdraw(guard: { id: string; askedBy: string; now: Date }): Promise<boolean>;
  /** The platform audit log, in this transaction. */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

export type ApprovalPorts = {
  inTransaction<T>(work: (store: ApprovalStore) => Promise<T>): Promise<T>;
  /** PLATFORM_OPERATOR_EMAILS, lower-case, as the operator team reads it. */
  configuredOwners(): ReadonlySet<string>;
  now(): Date;
};

/** The operator's id comes from the session, never the form. */
export type AskInput = { actorId: string; action: OperatorAction; input: unknown };
/**
 * `alsoNeeds`: the rights what the request applies needs beyond its own action (AIV-P2-226: an "act now" message, one to
 * chosen workspaces). The caller reads them from the stored request; both people must hold them, as they must the action.
 * Required, so every caller states them: an empty list where what the request applies needs none.
 */
type Rights = { alsoNeeds: readonly OperatorAction[] };
export type AgreeInput = { actorId: string; requestId: string; action: OperatorAction; input: unknown } & Rights;
export type RefuseInput = { actorId: string; requestId: string } & Rights;
export type WithdrawInput = { actorId: string; requestId: string };

// Audit values: the action's name only. The input stays in the request (AGENTS.md 1.2: no email, no free text here).
const entry = (
  actorId: string,
  action: `approval.${'asked' | 'agreed' | 'refused' | 'withdrawn'}`,
  request: { id: string; action: OperatorAction },
) =>
  ({
    actorId,
    action,
    subject: { type: 'approval_request', id: request.id },
    after: { operatorAction: request.action },
  }) as const;

export function approvalUseCases({ inTransaction, configuredOwners, now }: ApprovalPorts) {
  /**
   * The request, once the decider is a second person whose role may do its action now, and the asker's still may
   * (ADR-029 point 8). Both roles are read from the team, their rows locked, in the decision's own transaction.
   */
  const decidable = async (store: ApprovalStore, { requestId, actorId, alsoNeeds }: RefuseInput, agreeing: boolean) => {
    const request = await store.byId(requestId);
    if (!request) throw new ApprovalError('not_usable');
    if (request.askedBy === actorId) throw new ApprovalError('same_person');
    const rows = await store.operatorsByUserIds([actorId, request.askedBy]);
    const may = (userId: string) => {
      const row = rows.find((each) => each.userId === userId);
      const role = row ? teamRole(row, configuredOwners(), now()) : null;
      // SAFETY: mutation check: checked `request.action` alone here -> "an Act now message: Marketing may neither agree nor refuse" and "an asker who lost act now" failed (ops-second-person.test.ts)
      return role !== null && [request.action, ...alsoNeeds].every((right) => operatorMay(role, right));
    };
    if (!may(actorId)) throw new ApprovalError('role_refused');
    // Refusing changes nothing, so it stays possible when the asker has left: that is how such a request is cleared.
    if (agreeing && !may(request.askedBy)) throw new ApprovalError('asker_gone');
    return request;
  };

  return {
    async ask({ actorId, action, input }: AskInput): Promise<{ id: string; alreadyWaiting: boolean }> {
      const askedAt = now();
      const hash = inputHash(input);
      return inTransaction(async (store) => {
        await store.expire(action, hash, askedAt);
        const id = await store.insert({
          action,
          input,
          inputHash: hash,
          askedBy: actorId,
          askedAt,
          expiresAt: expiresAt(askedAt),
        });
        if (id === null) {
          // The same change is already waiting: one request, so one agreement can apply it once.
          const existing = await store.openId(action, hash);
          if (!existing) throw new Error('ops.approval_request: no open request after a refused insert');
          return { id: existing, alreadyWaiting: true };
        }
        await store.recordPlatform(entry(actorId, 'approval.asked', { id, action }));
        return { id, alreadyWaiting: false };
      });
    },

    waiting: (): Promise<ApprovalRequest[]> => inTransaction((store) => store.waiting(now())),

    /**
     * Run inside the transaction of the change the request allows, with the action and input that change applies. Throws,
     * so that transaction rolls back, unless this is the one use of an undecided, unexpired request for exactly them.
     */
    async agree(store: ApprovalStore, { action, input, ...who }: AgreeInput): Promise<void> {
      const { actorId } = who;
      const request = await decidable(store, who, true);
      const used = await store.agree({
        id: request.id,
        decidedBy: actorId,
        action,
        inputHash: inputHash(input),
        now: now(),
      });
      if (!used) throw new ApprovalError('not_usable');
      await store.recordPlatform(entry(actorId, 'approval.agreed', request));
    },

    async refuse(who: RefuseInput): Promise<void> {
      const { actorId } = who;
      await inTransaction(async (store) => {
        const request = await decidable(store, who, false);
        if (!(await store.refuse({ id: request.id, decidedBy: actorId, now: now() })))
          throw new ApprovalError('not_usable');
        await store.recordPlatform(entry(actorId, 'approval.refused', request));
      });
    },

    /** "Take back" (AIV-P2-227): the asker alone closes their own waiting request; nobody can agree to it after. */
    async withdraw({ actorId, requestId }: WithdrawInput): Promise<void> {
      await inTransaction(async (store) => {
        const request = await store.byId(requestId);
        if (!request) throw new ApprovalError('not_usable');
        if (request.askedBy !== actorId) throw new ApprovalError('not_asker');
        if (!(await store.withdraw({ id: request.id, askedBy: actorId, now: now() })))
          throw new ApprovalError('not_usable');
        await store.recordPlatform(entry(actorId, 'approval.withdrawn', request));
      });
    },
  };
}
