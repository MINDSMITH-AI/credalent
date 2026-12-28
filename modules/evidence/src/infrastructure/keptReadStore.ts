import type { Tx } from '@credalent/db';
import { and, eq } from 'drizzle-orm';
import type { KeptRead, KeptReadStore } from '../application/keptReads.ts';
import { keptRead } from './schema.ts';

/** The workspace filter here is the first layer; row-level security below it (ADR-005). */
export const keptReadStore = (tx: Tx): KeptReadStore => ({
  async keep(workspaceId, { kind, input }, at) {
    const address = 'url' in input ? input.url : input.login;
    const kept = await tx
      .insert(keptRead)
      .values({ workspaceId, candidateId: input.candidateId, kind, address, input: { ...input }, keptAt: at })
      .onConflictDoNothing()
      .returning({ address: keptRead.address });
    return kept.length > 0;
  },
  async addresses(workspaceId, candidateId) {
    const rows = await tx
      .select({ address: keptRead.address })
      .from(keptRead)
      .where(and(eq(keptRead.workspaceId, workspaceId), eq(keptRead.candidateId, candidateId)));
    return rows.map((r) => r.address);
  },
  async take(workspaceId, candidateId) {
    const rows = await tx
      .delete(keptRead)
      .where(and(eq(keptRead.workspaceId, workspaceId), eq(keptRead.candidateId, candidateId)))
      .returning();
    return (
      rows
        .toSorted((a, b) => a.keptAt.getTime() - b.keptAt.getTime() || a.address.localeCompare(b.address))
        // The row's candidate, not the input's: a duplicate merge moves the row (AIV-P2-160).
        .map((r) => ({ kind: r.kind, input: { ...r.input, candidateId: r.candidateId } }) as KeptRead)
    );
  },
});
