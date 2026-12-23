// The worker's feature guard (AIV-P5-043, ADR-023 point 5), beside the web app's (apps/web/src/server/features.ts): the
// same decision, asked by this composition root at job intake. A module is only told what to do (run, or wait), never
// why or which plan, so intake, evidence and interviews import nothing from billing.
import type { FeatureKey, WorkspaceEntitlementsContract } from '@credalent/billing';
import type { Handler } from '@credalent/db/consumer';
import type { Envelope } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import { log } from '@credalent/observability';

/** How much of a quota the workspace has used; undefined while nothing counts it. */
export type Used = (workspaceId: string) => Promise<number | undefined>;

/** How long held work waits before it is asked about again: a new month, or a changed plan, lets it run. */
export const HOLD_MS = 6 * 60 * 60_000;

export function createFeatureGate({
  entitlements,
  used,
  later,
  now,
}: {
  entitlements: Pick<WorkspaceEntitlementsContract, 'check'>;
  used: Partial<Record<FeatureKey, Used>>;
  /** Schedules the message again; the queue is the one the handler consumes. */
  later(envelope: Envelope, at: Date): Promise<unknown>;
  now(): Date;
}) {
  const allows = async (workspaceId: string, key: FeatureKey) =>
    (await entitlements.check(workspaceId, key, await used[key]?.(workspaceId))) === 'allowed';
  return {
    allows,
    /**
     * The handler, run only when the workspace may start this work. Held work is not dropped or failed: a copy (a new
     * message id, so it is not taken for a repeat) is scheduled, and this one completes with nothing read or written.
     */
    hold<P>(handler: Handler<P>, key: FeatureKey): Handler<P> {
      const wait = async (envelope: Envelope) => {
        await later({ ...envelope, id: uuidv7() }, new Date(now().getTime() + HOLD_MS));
        // Ids and the key only (AGENTS.md 1.2).
        log.info(
          { 'outbox.event_id': envelope.id, 'workspace.id': envelope.workspaceId, key },
          'work held for a feature limit',
        );
      };
      if (handler.run)
        return {
          ...handler,
          run: async (steps, payload, envelope, delivery) =>
            (await allows(envelope.workspaceId, key))
              ? handler.run(steps, payload, envelope, delivery)
              : wait(envelope),
        };
      return {
        ...handler,
        handle: async (tx, payload, envelope, delivery) =>
          (await allows(envelope.workspaceId, key)) ? handler.handle(tx, payload, envelope, delivery) : wait(envelope),
      };
    },
  };
}
