import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { and, asc, eq, getTableColumns, gt, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { ApprovalStore } from '../application/approvals.ts';
import type { OperatorAction } from '../domain/permissions.ts';
import type { OperatorStore } from '../application/operators.ts';
import type { SettingsStore } from '../application/settings.ts';
import { approvalRequest, operator, platformSetting } from './schema.ts';

/** The settings store over one transaction; the platform audit write joins that transaction. */
export function settingsStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): SettingsStore {
  return {
    async approvalRequired(options) {
      const query = tx.select({ value: platformSetting.approvalRequired }).from(platformSetting);
      const [row] = await (options?.lock ? query.for('update') : query);
      return row?.value ?? null;
    },
    async setApprovalRequired(required, operatorId) {
      // shortcut: the database clock, as for created_at elsewhere; move to the Clock port when this module has one.
      const changed = await tx
        .update(platformSetting)
        .set({ approvalRequired: required, updatedBy: operatorId, updatedAt: sql`now()` })
        .returning({ id: platformSetting.id });
      // No row means migration 0001 did not run: fail rather than audit a change that did not happen.
      if (changed.length === 0) throw new Error('ops.platform_setting has no row');
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}

/** The operator team over one transaction; the platform audit write joins that transaction. */
export function operatorStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): OperatorStore {
  const { createdAt: _, ...columns } = getTableColumns(operator);
  return {
    async byEmail(email) {
      const [row] = await tx.select(columns).from(operator).where(eq(operator.email, email));
      return row ?? null;
    },
    all: () => tx.select(columns).from(operator).orderBy(asc(operator.createdAt), asc(operator.id)),
    async byId(id) {
      const [row] = await tx.select(columns).from(operator).where(eq(operator.id, id)).for('update');
      return row ?? null;
    },
    lockOwners: () =>
      tx.select(columns).from(operator).where(eq(operator.role, 'owner')).orderBy(asc(operator.id)).for('update'),
    async insert(fields) {
      const [row] = await tx.insert(operator).values(fields).onConflictDoNothing().returning({ id: operator.id });
      return row?.id ?? null;
    },
    async update(id, fields) {
      await tx.update(operator).set(fields).where(eq(operator.id, id));
    },
    async remove(id) {
      await tx.delete(operator).where(eq(operator.id, id));
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}

/** An undecided request that has not expired at `now`: the only kind a decision may change. */
const open = (id: string, now: Date) =>
  and(eq(approvalRequest.id, id), isNull(approvalRequest.decision), gt(approvalRequest.expiresAt, now));

const sameOpen = (action: OperatorAction, inputHash: string) =>
  and(eq(approvalRequest.action, action), eq(approvalRequest.inputHash, inputHash), isNull(approvalRequest.decision));

/** The approval requests over one transaction: the caller's own for the agree step, so it commits with the change. */
export function approvalStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): ApprovalStore {
  const { createdAt: _, ...operatorColumns } = getTableColumns(operator);
  const columns = {
    id: approvalRequest.id,
    // Written only from an OperatorAction (insert below).
    action: sql<OperatorAction>`${approvalRequest.action}`,
    input: approvalRequest.input,
    askedBy: approvalRequest.askedBy,
    askedAt: approvalRequest.askedAt,
    expiresAt: approvalRequest.expiresAt,
  };
  return {
    async insert(request) {
      const [row] = await tx
        .insert(approvalRequest)
        .values(request)
        .onConflictDoNothing()
        .returning({ id: approvalRequest.id });
      return row?.id ?? null;
    },
    async expire(action, inputHash, now) {
      await tx
        .update(approvalRequest)
        .set({ decision: 'expired', decidedAt: now })
        .where(and(sameOpen(action, inputHash), lte(approvalRequest.expiresAt, now)));
    },
    async openId(action, inputHash) {
      const [row] = await tx
        .select({ id: approvalRequest.id })
        .from(approvalRequest)
        .where(sameOpen(action, inputHash));
      return row?.id ?? null;
    },
    waiting: (now) =>
      tx
        .select(columns)
        .from(approvalRequest)
        .where(and(isNull(approvalRequest.decision), gt(approvalRequest.expiresAt, now)))
        .orderBy(asc(approvalRequest.askedAt)),
    async byId(id) {
      const [row] = await tx.select(columns).from(approvalRequest).where(eq(approvalRequest.id, id));
      return row ?? null;
    },
    operatorsByUserIds: (userIds) =>
      tx
        .select(operatorColumns)
        .from(operator)
        .where(inArray(operator.userId, [...userIds]))
        .orderBy(asc(operator.id))
        .for('share'),
    async agree({ id, decidedBy, action, inputHash, now }) {
      const used = await tx
        .update(approvalRequest)
        .set({ decidedBy, decision: 'agreed', decidedAt: now, usedAt: now })
        .where(and(open(id, now), eq(approvalRequest.action, action), eq(approvalRequest.inputHash, inputHash)))
        .returning({ id: approvalRequest.id });
      return used.length === 1;
    },
    async refuse({ id, decidedBy, now }) {
      const refused = await tx
        .update(approvalRequest)
        .set({ decidedBy, decision: 'refused', decidedAt: now })
        .where(open(id, now))
        .returning({ id: approvalRequest.id });
      return refused.length === 1;
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
