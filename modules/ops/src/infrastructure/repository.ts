import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { and, asc, count, desc, eq, getTableColumns, gt, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import type { ApprovalStore } from '../application/approvals.ts';
import type { BellStore } from '../application/bell.ts';
import type { BusinessStore } from '../application/business.ts';
import type { OperatorAction } from '../domain/permissions.ts';
import type { OperatorStore } from '../application/operators.ts';
import type { ModelChangeStore } from '../application/modelChanges.ts';
import type { RoleRequestStore } from '../application/roleRequests.ts';
import { ROLE_REQUEST_STATUSES } from '../domain/roleRequests.ts';
import type { SettingsStore } from '../application/settings.ts';
import {
  approvalRequest,
  businessMonth,
  companySource,
  modelChangeLog,
  operator,
  operatorBell,
  operatorInvitation,
  platformSetting,
  roleRequest,
  visitDay,
} from './schema.ts';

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
    async alertLines(options) {
      const query = tx
        .select({
          agreementMin: platformSetting.agreementMin,
          overridesMax: platformSetting.overridesMax,
          disputesMax: platformSetting.disputesMax,
        })
        .from(platformSetting);
      const [row] = await (options?.lock ? query.for('update') : query);
      return row ?? null;
    },
    async setAlertLines(lines, operatorId) {
      const changed = await tx
        .update(platformSetting)
        .set({ ...lines, updatedBy: operatorId, updatedAt: sql`now()` })
        .returning({ id: platformSetting.id });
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
    tx,
    async byUserId(userId, lock) {
      const query = tx.select(columns).from(operator).where(eq(operator.userId, userId));
      const [row] = await (lock === 'read' ? query : query.for('share'));
      return row ?? null;
    },
    async joinedAt(id) {
      const [row] = await tx.select({ at: operator.createdAt }).from(operator).where(eq(operator.id, id));
      return row?.at ?? null;
    },
    async insertInvitation(invitation) {
      const [row] = await tx
        .insert(operatorInvitation)
        .values(invitation)
        .onConflictDoNothing()
        .returning(invitationColumns);
      return row ?? null;
    },
    async invitation(by, lock) {
      const query = tx
        .select(invitationColumns)
        .from(operatorInvitation)
        .where(
          'id' in by
            ? eq(operatorInvitation.id, by.id)
            : 'tokenHash' in by
              ? eq(operatorInvitation.tokenHash, by.tokenHash)
              : and(eq(operatorInvitation.email, by.pendingEmail), pendingInvitation),
        );
      const [row] = await (lock === 'read' ? query : query.for('update'));
      return row ?? null;
    },
    pendingInvitations: () =>
      tx
        .select(invitationColumns)
        .from(operatorInvitation)
        .where(pendingInvitation)
        .orderBy(asc(operatorInvitation.createdAt), asc(operatorInvitation.email)),
    async closeInvitation(id, as, at) {
      const closed = await tx
        .update(operatorInvitation)
        .set({ [as]: at })
        .where(and(eq(operatorInvitation.id, id), pendingInvitation))
        .returning({ id: operatorInvitation.id });
      return closed.length === 1;
    },
    async replaceInvitationLink(id, link) {
      const replaced = await tx
        .update(operatorInvitation)
        .set(link)
        .where(and(eq(operatorInvitation.id, id), pendingInvitation))
        .returning({ id: operatorInvitation.id });
      return replaced.length === 1;
    },
  };
}

// Never the link's hash: nothing outside this file reads it.
const { tokenHash: _hash, ...invitationColumns } = getTableColumns(operatorInvitation);
const pendingInvitation = and(isNull(operatorInvitation.acceptedAt), isNull(operatorInvitation.revokedAt));

/** Each operator's own bell over one transaction; the platform audit write joins that transaction. */
export function bellStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): BellStore {
  const { userId: owner, ...columns } = getTableColumns(operatorBell);
  const get: BellStore['get'] = async (userId) => {
    const [row] = await tx.select(columns).from(operatorBell).where(eq(owner, userId));
    return row ?? null;
  };
  return {
    get,
    all: () => tx.select().from(operatorBell),
    async save(userId, fields) {
      await tx
        .insert(operatorBell)
        .values({ userId, ...fields })
        .onConflictDoUpdate({ target: owner, set: fields });
    },
    async forChange(userId) {
      // The team row is the lock: two presses of the switch run one after the other.
      const [row] = await tx
        .select({ id: operator.id })
        .from(operator)
        .where(eq(operator.userId, userId))
        .for('update');
      return row ? { operatorId: row.id, email: (await get(userId))?.email ?? true } : null;
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}

/** The business records over one transaction; the platform audit write joins that transaction. */
export function businessStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): BusinessStore {
  return {
    months: () => {
      const { updatedBy: _by, updatedAt: _at, ...columns } = getTableColumns(businessMonth);
      return tx.select(columns).from(businessMonth).orderBy(asc(businessMonth.month));
    },
    async saveMonth(month, fields, operatorId, now) {
      // Saved by a person, so no longer an example.
      const values = { ...fields, example: false, updatedBy: operatorId, updatedAt: now };
      await tx
        .insert(businessMonth)
        .values({ month, ...values })
        .onConflictDoUpdate({ target: businessMonth.month, set: values });
    },
    visitsByMonth: () => {
      const month = sql<string>`to_char(${visitDay.day}, 'YYYY-MM')`;
      return tx
        .select({
          month,
          audience: visitDay.audience,
          source: visitDay.source,
          example: visitDay.example,
          visits: sql<number>`sum(${visitDay.visits})`.mapWith(Number),
          signUps: sql<number>`sum(${visitDay.signUps})`.mapWith(Number),
        })
        .from(visitDay)
        .groupBy(month, visitDay.audience, visitDay.source, visitDay.example)
        .orderBy(month);
    },
    async count(key, what) {
      const column = visitDay[what];
      await tx
        .insert(visitDay)
        .values({ ...key, [what]: 1 })
        .onConflictDoUpdate({
          target: [visitDay.day, visitDay.audience, visitDay.source, visitDay.example],
          set: { [what]: sql`${column} + 1` },
        });
    },
    async companySources() {
      const rows = await tx.select().from(companySource);
      return Object.fromEntries(rows.map((row) => [row.workspaceId, row.source]));
    },
    async setCompanySource(workspaceId, source) {
      // The first answer stands: a later visit never rewrites where a company came from.
      await tx.insert(companySource).values({ workspaceId, source }).onConflictDoNothing();
    },
    async decisionOn() {
      const [row] = await tx.select({ day: platformSetting.decisionOn }).from(platformSetting);
      return row?.day ?? null;
    },
    async setDecisionOn(day, operatorId) {
      const changed = await tx
        .update(platformSetting)
        .set({ decisionOn: day, updatedBy: operatorId, updatedAt: sql`now()` })
        .returning({ id: platformSetting.id });
      if (changed.length === 0) throw new Error('ops.platform_setting has no row');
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
    async withdraw({ id, askedBy, now }) {
      const withdrawn = await tx
        .update(approvalRequest)
        .set({ decidedBy: askedBy, decision: 'withdrawn', decidedAt: now })
        .where(open(id, now))
        .returning({ id: approvalRequest.id });
      return withdrawn.length === 1;
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}

/** The website's role requests over one transaction; the platform audit write joins that transaction. */
export function roleRequestStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): RoleRequestStore {
  const { decidedBy: _by, decidedAt: _at, ...columns } = getTableColumns(roleRequest);
  return {
    async add(request) {
      await tx.insert(roleRequest).values(request).onConflictDoNothing();
    },
    async counts() {
      const rows = await tx
        .select({ status: roleRequest.status, n: count() })
        .from(roleRequest)
        .groupBy(roleRequest.status);
      const counts = Object.fromEntries(ROLE_REQUEST_STATUSES.map((s) => [s, 0]));
      for (const row of rows) counts[row.status] = row.n;
      return counts as Record<(typeof ROLE_REQUEST_STATUSES)[number], number>;
    },
    // Open: the longest waiting first. Handled and declined: the newest first.
    page: (status, offset, limit) =>
      tx
        .select(columns)
        .from(roleRequest)
        .where(eq(roleRequest.status, status))
        .orderBy((status === 'open' ? asc : desc)(roleRequest.receivedAt), asc(roleRequest.id))
        .offset(offset)
        .limit(limit),
    async close(id, status, decidedBy, decidedAt) {
      const changed = await tx
        .update(roleRequest)
        .set({ status, decidedBy, decidedAt })
        .where(and(eq(roleRequest.id, id), eq(roleRequest.status, 'open')))
        .returning({ id: roleRequest.id });
      return changed.length === 1;
    },
    async deleteReceivedBefore(cutoff) {
      const gone = await tx
        .delete(roleRequest)
        .where(lt(roleRequest.receivedAt, cutoff))
        .returning({ id: roleRequest.id });
      return gone.map((row) => row.id);
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}

export function modelChangeStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): ModelChangeStore {
  const { createdBy: _by, createdAt: _at, ...columns } = getTableColumns(modelChangeLog);
  const one = (id: string) => tx.select(columns).from(modelChangeLog).where(eq(modelChangeLog.id, id));
  return {
    list: () =>
      tx.select(columns).from(modelChangeLog).orderBy(desc(modelChangeLog.releasedOn), desc(modelChangeLog.version)),
    async add(change) {
      const [row] = await tx
        .insert(modelChangeLog)
        .values(change)
        .onConflictDoNothing()
        .returning({ id: modelChangeLog.id });
      return row?.id ?? null;
    },
    // The app may update the sentence only, and FOR NO KEY UPDATE needs no more than that.
    lock: async (id) => (await one(id).for('no key update'))[0] ?? null,
    async versionExists(version) {
      const rows = await tx
        .select({ id: modelChangeLog.id })
        .from(modelChangeLog)
        .where(eq(modelChangeLog.version, version));
      return rows.length > 0;
    },
    async setSentence(id, sentence) {
      await tx.update(modelChangeLog).set({ sentence }).where(eq(modelChangeLog.id, id));
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
