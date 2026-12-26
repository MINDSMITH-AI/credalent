// Retention (ADR-028 point 7): a request left "fixed" for 14 days is closed, and a closed one is deleted after 24 months
// with its messages and its index row.
import type { Tx } from '@credalent/db/client';
import { log } from '@credalent/observability';
import { FIXED_FOR_DAYS } from '../domain/request.ts';
import type { Index, Store } from './ports.ts';

const KEEP_MONTHS = 24;
const DAY = 86_400_000;

type Row = { requestId: string; workspaceId: string };

export function purgeRequests(p: {
  index: Pick<Index, 'closedBefore' | 'fixedBefore'>;
  inWorkspace<T>(workspaceId: string, work: (store: Store, tx: Tx) => Promise<T>): Promise<T>;
  /** The audit entry, last in its transaction. */
  audit(tx: Tx, row: Row, action: 'support.request_closed' | 'support.request_purged'): Promise<void>;
  now(): Date;
}) {
  return async () => {
    const at = p.now();
    const answerBy = new Date(at.getTime() - FIXED_FOR_DAYS * DAY);
    const keptSince = new Date(at);
    keptSince.setUTCMonth(keptSince.getUTCMonth() - KEEP_MONTHS);
    let failed = 0;

    /** Each row in its own transaction, so one that fails leaves the rest to run; returns how many changed. */
    async function each(
      rows: Row[],
      action: 'support.request_closed' | 'support.request_purged',
      change: (store: Store, requestId: string) => Promise<boolean>,
    ) {
      let changed = 0;
      for (const row of rows)
        try {
          const done = await p.inWorkspace(row.workspaceId, async (store, tx) => {
            if (!(await change(store, row.requestId))) return false;
            await p.audit(tx, row, action);
            return true;
          });
          if (done) changed++;
        } catch (error) {
          // The error's name only: its text can carry a row's values. The next daily run tries it again.
          failed++;
          log.error(
            { area: 'support', ...row, 'error.type': error instanceof Error ? error.name : 'unknown' },
            'support request retention failed for a request',
          );
        }
      return changed;
    }

    const closed = await each(await p.index.fixedBefore(answerBy), 'support.request_closed', (store, requestId) =>
      store.closeFixed(requestId, answerBy, at),
    );
    const requests = await each(await p.index.closedBefore(keptSince), 'support.request_purged', (store, requestId) =>
      store.delete(requestId),
    );
    return { closed, requests, failed };
  };
}
