import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { asc, eq, sql } from 'drizzle-orm';
import type { FeatureStore } from '../application/features.ts';
import { FEATURE_GROUPS } from '../domain/feature.ts';
import { feature } from './schema.ts';

const columns = {
  key: feature.key,
  label: feature.label,
  group: feature.group,
  type: feature.type,
  routes: feature.routes,
};

/** The master over one transaction; the platform audit write joins that transaction. */
export function featureStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): FeatureStore {
  return {
    // Grouped in the order the groups are listed, then by position within a group.
    list: () =>
      tx
        .select(columns)
        .from(feature)
        .orderBy(
          sql`array_position(array[${sql.join(
            FEATURE_GROUPS.map((g) => sql`${g}`),
            sql`, `,
          )}]::text[], ${feature.group})`,
          asc(feature.position),
        ),
    async find(key, options) {
      const query = tx.select(columns).from(feature).where(eq(feature.key, key));
      const [row] = await (options?.lock ? query.for('update') : query);
      return row ?? null;
    },
    async insert(added) {
      // shortcut: the database clock, as ops.platform_setting does; move to the Clock port when this module has one.
      // shortcut: max(position) + 1 can give two features that are added at once the same position (the order between
      // them is then arbitrary, never wrong); add a unique index or a sequence if the order must be strict.
      const inserted = await tx
        .insert(feature)
        .values({
          ...added,
          position: sql`(select coalesce(max(position), 0) + 1 from billing.feature)`,
          createdAt: sql`now()`,
          updatedAt: sql`now()`,
        })
        .onConflictDoNothing()
        .returning({ key: feature.key });
      return inserted.length > 0;
    },
    async update(key, fields) {
      await tx
        .update(feature)
        .set({ ...fields, updatedAt: sql`now()` })
        .where(eq(feature.key, key));
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
