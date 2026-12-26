// Closed requests are kept 24 months (ADR-028 point 7), then deleted with their messages and their index row.
import type { Tx } from '@credalent/db/client';
import type { Index, Store } from './ports.ts';

const KEEP_MONTHS = 24;

export function purgeRequests(p: {
  index: Pick<Index, 'closedBefore'>;
  inWorkspace<T>(workspaceId: string, work: (store: Store, tx: Tx) => Promise<T>): Promise<T>;
  /** The audit entry, last in the deleting transaction. */
  audit(tx: Tx, workspaceId: string, requestId: string): Promise<void>;
  now(): Date;
}) {
  return async () => {
    const cutoff = p.now();
    cutoff.setUTCMonth(cutoff.getUTCMonth() - KEEP_MONTHS);
    const old = await p.index.closedBefore(cutoff);
    for (const { requestId, workspaceId } of old)
      await p.inWorkspace(workspaceId, async (store, tx) => {
        await store.delete(requestId);
        await p.audit(tx, workspaceId, requestId);
      });
    return { requests: old.length };
  };
}
