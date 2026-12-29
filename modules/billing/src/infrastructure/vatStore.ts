import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
import { eq, sql } from 'drizzle-orm';
import type { VatStore } from '../application/vat.ts';
import { vatRule, vatVersion } from './schema.ts';

// One key for every vat save, held until commit: the second save then reads the version the first published.
const LOCK_KEY = 'billing.vat_master';

/** The master over one transaction; the platform audit write joins that transaction. */
export function vatStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): VatStore {
  return {
    async lock() {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${LOCK_KEY}))`);
    },
    async rules() {
      const rows = await tx
        .select({
          version: vatRule.version,
          versionId: vatVersion.id,
          countryKey: vatRule.countryKey,
          label: vatRule.label,
          treatment: vatRule.treatment,
          rateBp: vatRule.rateBp,
          currency: vatRule.currency,
          effectiveFrom: vatRule.effectiveFrom,
          retired: vatRule.retired,
          publishedBy: vatVersion.publishedBy,
          publishedAt: vatVersion.publishedAt,
          reason: vatVersion.reason,
        })
        .from(vatRule)
        .innerJoin(vatVersion, eq(vatVersion.version, vatRule.version));
      return rows;
    },
    async publish(rule, { operatorId, reason, at }) {
      const [{ next } = { next: 1 }] = await tx.execute<{ next: number }>(
        sql`select coalesce(max(version), 0) + 1 as next from billing.vat_version`,
      );
      const versionId = uuidv7();
      await tx
        .insert(vatVersion)
        .values({ id: versionId, version: next, publishedBy: operatorId, reason, publishedAt: at });
      await tx.insert(vatRule).values({
        version: next,
        countryKey: rule.countryKey,
        label: rule.label,
        treatment: rule.treatment,
        rateBp: rule.rateBp,
        currency: rule.currency,
        effectiveFrom: rule.effectiveFrom,
        retired: rule.retired,
      });
      return { version: next, versionId };
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
