// The worker's feature guard (AIV-P5-043, ADR-023 point 5), beside the web app's (apps/web/src/server/features.ts): the
// same decision, asked by this composition root at job intake. A module is only told what to do (run, or wait), never
// why or which plan, so intake, evidence and interviews import nothing from billing.
import { createHash } from 'node:crypto';
import type { FeatureKey, WorkspaceEntitlementsContract } from '@credalent/billing';
import type { Handler } from '@credalent/db/consumer';
import type { Envelope } from '@credalent/db/outbox';
import { EvidenceMappingRequestedV1 } from '@credalent/evidence';
import { log } from '@credalent/observability';

/** How much of a quota the workspace has used; undefined while nothing counts it. */
export type Used = (workspaceId: string) => Promise<number | undefined>;

/** How long held work waits before it is asked about again: a new month, or a changed plan, lets it run. */
export const HOLD_MS = 6 * 60 * 60_000;

export type HeldWork<P> = {
  /** False when this one uses none of the quota (a re-run), so it runs whatever is left. */
  uses?(workspaceId: string, payload: P): Promise<boolean>;
  /** The later copy could not be scheduled on the last delivery: record it where a person sees it. */
  lost?(workspaceId: string, payload: P): Promise<unknown>;
};

// The same new id however often this message is delivered, so a copy scheduled twice is handled once (the inbox).
const copyId = (id: string) => {
  const h = createHash('sha256').update(`held:${id}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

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
     * The workspaces whose plan has `key`, asked one at a time (the side pool has one connection). One that cannot be
     * read is skipped this pass, never the rest of them. Ids and the key only are logged (AGENTS.md 1.2).
     */
    async workspacesWith(workspaceIds: readonly string[], key: FeatureKey): Promise<string[]> {
      const has: string[] = [];
      for (const id of workspaceIds) {
        try {
          if (await allows(id, key)) has.push(id);
          else log.info({ 'workspace.id': id, code: key }, 'reminder skipped for the plan');
        } catch (error) {
          log.error(
            { 'workspace.id': id, code: key, 'error.type': error instanceof Error ? error.name : 'unknown' },
            'plan check for a reminder failed',
          );
        }
      }
      return has;
    },
    /**
     * The handler, run only when the workspace may start this work. Held work is not dropped or failed: a copy (a new
     * message id, so it is not taken for a repeat) is scheduled, and this one completes with nothing read or written.
     */
    hold<P>(handler: Handler<P>, key: FeatureKey, work: HeldWork<P> = {}): Handler<P> {
      const runs = async (workspaceId: string, payload: P) =>
        (await allows(workspaceId, key)) || (work.uses !== undefined && !(await work.uses(workspaceId, payload)));
      const wait = async (envelope: Envelope, payload: P, last: boolean | undefined) => {
        try {
          await later({ ...envelope, id: copyId(envelope.id) }, new Date(now().getTime() + HOLD_MS));
        } catch (error) {
          // Dead-lettered after this throw: the work must not vanish silently. Never why it was held.
          if (last) await work.lost?.(envelope.workspaceId, payload);
          throw error;
        }
        log.info(
          { 'outbox.event_id': envelope.id, 'workspace.id': envelope.workspaceId, code: key },
          'work held for a feature limit',
        );
      };
      if (handler.run)
        return {
          ...handler,
          run: async (steps, payload, envelope, delivery) =>
            (await runs(envelope.workspaceId, payload))
              ? handler.run(steps, payload, envelope, delivery)
              : wait(envelope, payload, delivery?.last),
        };
      return {
        ...handler,
        handle: async (tx, payload, envelope, delivery) =>
          (await runs(envelope.workspaceId, payload))
            ? handler.handle(tx, payload, envelope, delivery)
            : wait(envelope, payload, delivery?.last),
      };
    },
  };
}

type Gate = ReturnType<typeof createFeatureGate>;

/**
 * The evidence mapping handlers with the monthly quota on a new evidence check (main.ts passes them all through here):
 * only the request to map is held; a mapping already asked for by another event goes through it.
 */
export const holdEvidenceChecks = (gate: Gate, handlers: Handler<unknown>[], work: HeldWork<unknown> = {}) =>
  handlers.map((handler) =>
    handler.event.type === EvidenceMappingRequestedV1.type ? gate.hold(handler, 'evidence.checks', work) : handler,
  );

/** A mapping request, as the quota reads it. */
export type MappingRequest = { candidateId: string; jobId: string; match?: true | undefined };

/**
 * Whether the quota may hold this mapping: only an application's first evidence check uses it (owner, 23 Dec 2026). A
 * talent-match run (someone who did not apply) and a re-run use none: the evidence module says whether this person was
 * checked since they applied (before the meter existed too), and the meter whether the application was counted.
 */
export const firstEvidenceCheck =
  ({
    applicationOf,
    checkedSince,
    counted,
  }: {
    applicationOf(
      workspaceId: string,
      candidateId: string,
      jobId: string,
    ): Promise<{ id: string; receivedAt: Date } | null>;
    checkedSince(workspaceId: string, candidateId: string, jobId: string, since: Date): Promise<boolean>;
    counted(workspaceId: string, applicationId: string): Promise<boolean>;
  }) =>
  async (workspaceId: string, { candidateId, jobId, match }: MappingRequest) => {
    if (match) return false;
    const application = await applicationOf(workspaceId, candidateId, jobId);
    if (!application) return false;
    if (await checkedSince(workspaceId, candidateId, jobId, application.receivedAt)) return false;
    return !(await counted(workspaceId, application.id));
  };

/** Who is sent shortlist reminders: a workspace without the client page is not, as its link would show no pack. */
export const remindable = (gate: Gate, workspaces: readonly { id: string; status: string }[]) =>
  gate.workspacesWith(
    workspaces.filter((w) => w.status === 'active').map((w) => w.id),
    'packs.client',
  );
