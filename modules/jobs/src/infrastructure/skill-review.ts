import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { and, asc, eq, gte } from 'drizzle-orm';
import type { ProposalStore } from '../application/skill-review.ts';
import type { SkillProposal } from '../domain/skill-proposals.ts';
import { readCatalogueVersion } from './catalogue.ts';
import { catalogueVersion, skillProposal } from './schema.ts';

const toProposal = ({
  id,
  name,
  categoryGuess,
  source,
  excerpt,
  nearest,
  status,
  proposedAt,
  decidedAt,
  decidedReason,
  decidedSkill,
}: typeof skillProposal.$inferSelect): SkillProposal => ({
  id,
  name,
  categoryGuess,
  source,
  excerpt,
  nearest,
  status,
  proposedAt,
  decidedAt,
  decidedReason,
  decidedSkill,
});

/** The review queue over one transaction on the app's pool; the platform audit write joins it. */
export function proposalStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): ProposalStore {
  return {
    async skills() {
      const published = await readCatalogueVersion(tx, eq(catalogueVersion.status, 'published'));
      return published?.skills ?? [];
    },

    async pending() {
      const rows = await tx
        .select()
        .from(skillProposal)
        .where(eq(skillProposal.status, 'pending'))
        .orderBy(asc(skillProposal.proposedAt), asc(skillProposal.id));
      return rows.map(toProposal);
    },

    async get(id) {
      const [row] = await tx.select().from(skillProposal).where(eq(skillProposal.id, id));
      return row ? toProposal(row) : null;
    },

    async insertPending(rows) {
      const inserted = await tx
        .insert(skillProposal)
        .values(rows.map((r) => ({ ...r, nearest: [...r.nearest], status: 'pending' as const })))
        .onConflictDoNothing()
        .returning({ id: skillProposal.id });
      return inserted.length;
    },

    async rejectedSince(since) {
      const rows = await tx
        .select({ name: skillProposal.normalisedName })
        .from(skillProposal)
        .where(and(eq(skillProposal.status, 'rejected'), gte(skillProposal.decidedAt, since)));
      return new Set(rows.map((r) => r.name));
    },

    async reject(id, { operatorId, at, reason }) {
      const rows = await tx
        .update(skillProposal)
        .set({ status: 'rejected', decidedBy: operatorId, decidedAt: at, decidedReason: reason, excerpt: null })
        .where(and(eq(skillProposal.id, id), eq(skillProposal.status, 'pending')))
        .returning({ id: skillProposal.id });
      return rows.length > 0;
    },

    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
