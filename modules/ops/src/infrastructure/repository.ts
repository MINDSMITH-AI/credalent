import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { asc, eq, getTableColumns, sql } from 'drizzle-orm';
import type { BusinessStore } from '../application/business.ts';
import type { OperatorStore } from '../application/operators.ts';
import type { SettingsStore } from '../application/settings.ts';
import { businessMonth, companySource, operator, platformSetting, visitDay } from './schema.ts';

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
    all: () => tx.select(columns).from(operator),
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
