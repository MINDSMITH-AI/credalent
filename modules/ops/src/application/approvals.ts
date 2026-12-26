import type { NewPlatformEntry } from '@credalent/audit';
import { ApprovalError, expiresAt, inputHash, type ApprovalRequest } from '../domain/approvals.ts';
import { teamRole, type Operator } from '../domain/operators.ts';
import { operatorMay, type OperatorAction } from '../domain/permissions.ts';

/** The approval requests, the team rows they are checked against and the platform audit write, in one transaction. */
export type ApprovalStore = {
  insert(request: Omit<ApprovalRequest, 'id'> & { inputHash: string }): Promise<string>;
  /** Requests nobody has decided and that have not expired at `now`, oldest first. */
  waiting(now: Date): Promise<ApprovalRequest[]>;
  /** The request in any state, or null. */
  byId(id: string): Promise<ApprovalRequest | null>;
  operatorByUserId(userId: string): Promise<Operator | null>;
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
export type AgreeInput = { actorId: string; requestId: string; action: OperatorAction; input: unknown };
export type RefuseInput = { actorId: string; requestId: string };

// Audit values: the action's name only. The input stays in the request (AGENTS.md 1.2: no email, no free text here).
const entry = (
  actorId: string,
  action: `approval.${'asked' | 'agreed' | 'refused'}`,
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
   * (ADR-029 point 8). Both roles are read from the team in the decision's own transaction.
   */
  const decidable = async (store: ApprovalStore, requestId: string, actorId: string) => {
    const request = await store.byId(requestId);
    if (!request) throw new ApprovalError('not_usable');
    if (request.askedBy === actorId) throw new ApprovalError('same_person');
    const may = async (userId: string) => {
      const row = await store.operatorByUserId(userId);
      const role = row && teamRole(row, configuredOwners(), now());
      return role !== null && operatorMay(role, request.action);
    };
    if (!(await may(actorId))) throw new ApprovalError('role_refused');
    if (!(await may(request.askedBy))) throw new ApprovalError('asker_gone');
    return request;
  };

  return {
    async ask({ actorId, action, input }: AskInput): Promise<string> {
      const askedAt = now();
      return inTransaction(async (store) => {
        const id = await store.insert({
          action,
          input,
          inputHash: inputHash(input),
          askedBy: actorId,
          askedAt,
          expiresAt: expiresAt(askedAt),
        });
        await store.recordPlatform(entry(actorId, 'approval.asked', { id, action }));
        return id;
      });
    },

    waiting: (): Promise<ApprovalRequest[]> => inTransaction((store) => store.waiting(now())),

    /**
     * Run inside the transaction of the change the request allows, with the action and input that change applies. Throws,
     * so that transaction rolls back, unless this is the one use of an undecided, unexpired request for exactly them.
     */
    async agree(store: ApprovalStore, { actorId, requestId, action, input }: AgreeInput): Promise<void> {
      const request = await decidable(store, requestId, actorId);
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

    async refuse({ actorId, requestId }: RefuseInput): Promise<void> {
      await inTransaction(async (store) => {
        const request = await decidable(store, requestId, actorId);
        if (!(await store.refuse({ id: request.id, decidedBy: actorId, now: now() })))
          throw new ApprovalError('not_usable');
        await store.recordPlatform(entry(actorId, 'approval.refused', request));
      });
    },
  };
}
