import { dbFields, log, meter } from '@credalent/observability';
import { propagation, ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api';
import { and, eq } from 'drizzle-orm';
import { PoolTimeoutError, type Db, type Tx } from './client.ts';
import { envelopeSchema, type Envelope, type EventDefinition, type InboxTable } from './outbox.ts';
import { backoffMs } from './relay.ts';
import { withWorkspace } from './withWorkspace.ts';

/** One received message and how to settle it; the worker adapts a Service Bus message to this (apps/backend/worker). */
export type Delivery = {
  body: unknown;
  /** 1 on the first delivery. */
  deliveryCount: number;
  /** When the message was first enqueued, for the queue lag on telemetry (AIV-P1-125); unknown when absent. */
  enqueuedAt?: Date | undefined;
  /** Set on a copy the consumer scheduled itself: the deliveries already used and when a model outage began. */
  retry?: Retry | undefined;
  complete(): Promise<void>;
  abandon(): Promise<void>;
  deadLetter(reason: string): Promise<void>;
};

/**
 * What a handler that calls a model, GitHub, ACS or Document Intelligence uses to run read first, call outside, write
 * last (AIV-P1-422): it reads in `read`, makes its calls with no transaction open, and stores in `write`.
 */
export type Steps = {
  /** A short transaction in the envelope's workspace that claims nothing: the reads, and a failure to record. */
  read<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  /**
   * The write transaction. The first call claims the message's inbox row before `work`, so exactly one copy's results
   * are stored; a copy that lost the claim throws `AlreadyHandled`, which the consumer completes. A later call is a
   * plain transaction. A handler that never writes is claimed by the consumer when it returns.
   */
  write<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
};

/** Thrown by `Steps.write` when another copy of the message was handled first; never retried. */
export class AlreadyHandled extends Error {
  override name = 'AlreadyHandled';
}

/** `Steps` over one transaction, for a test or a caller that already holds one. */
export const stepsOver = (tx: Tx): Steps => ({ read: (work) => work(tx), write: (work) => work(tx) });

/** `Steps` that open real transactions in `workspaceId` and claim no inbox row: for a test or a one-off caller. */
export const plainSteps = (db: Db, workspaceId: string): Steps => ({
  read: (work) => withWorkspace(db, workspaceId, work),
  write: (work) => withWorkspace(db, workspaceId, work),
});

/** Runs a handler of either kind over `steps` (a `handle` handler in one write transaction): for a test. */
export const handleWith = <P>(
  handler: Handler<P>,
  steps: Steps,
  payload: P,
  envelope: Envelope,
  delivery?: { last: boolean },
): Promise<void> =>
  handler.handle
    ? steps.write((tx) => handler.handle(tx, payload, envelope, delivery))
    : handler.run(steps, payload, envelope, delivery);

/** Runs a handler of either kind in the one transaction `tx`: for a test, or a caller that already holds one. */
export const handleIn = <P>(
  handler: Handler<P>,
  tx: Tx,
  payload: P,
  envelope: Envelope,
  delivery?: { last: boolean },
): Promise<void> =>
  handler.handle
    ? handler.handle(tx, payload, envelope, delivery)
    : handler.run(stepsOver(tx), payload, envelope, delivery);

/** A module's handler for one event type, exported from its infrastructure and registered by the worker. */
export type Handler<P> = {
  event: EventDefinition<P>;
  /** The consuming module's `<m>.inbox` (`inboxTable`). */
  inbox: InboxTable;
  /** Unique per handler; with the message id, the inbox key. */
  consumer: string;
  /**
   * The handler still calls a model, GitHub, a web page or Blob storage while it holds its transaction, so it takes one
   * of the worker's `slots` first (AIV-P1-552). Not needed once it makes its calls between `steps`.
   */
  holdsWhileCalling?: true;
  /**
   * Runs for a suspended workspace too (AIV-P2-037): erasure, and what Credalent or a candidate is owed whatever the
   * customer's state, answering true for a message that must go. Every other handler's message is held until
   * reactivation. A method, so a handler of one payload stays a `Handler<unknown>`, as `handle` and `run` do.
   */
  whilePaused?(tx: Tx, payload: P): Promise<boolean>;
} & (
  | {
      /**
       * Runs in the envelope's workspace transaction (ADR-005), held for the whole handler; throw to retry.
       * `delivery.last` is true on the delivery that dead-letters on a throw, so a handler can record a visible failure
       * only then (AIV-P1-134). For a handler that calls nothing outside the database.
       */
      handle(tx: Tx, payload: P, envelope: Envelope, delivery?: { last: boolean }): Promise<void>;
      run?: undefined;
    }
  | {
      /** As `handle`, but opens its own short transactions through `steps`, and may call outside between them. */
      run(steps: Steps, payload: P, envelope: Envelope, delivery?: { last: boolean }): Promise<void>;
      handle?: undefined;
    }
);

/**
 * One module's part of erasing a person (AIV-P1-406, ADR-002): exported from its composition as `personErasure` and
 * run by the candidates module's erasure job, once per approved request. `erase` deletes what the module holds about
 * the person in the job's workspace-scoped transaction and returns row counts by table; it audits nothing (the job
 * audits last). `prepare` makes the outside calls first (a blob delete) and must be safe to repeat. `after` names the
 * participants that must have reported first, because their rows tell this one what to delete.
 */
export type ErasureParticipant = {
  name: string;
  after?: readonly string[];
  prepare?(read: Steps['read'], workspaceId: string, personId: string): Promise<void>;
  /** `completed` collects the ids of other requests this erasure ended, which the job audits (AIV-P5-061). */
  erase(tx: Tx, workspaceId: string, personId: string, completed?: string[]): Promise<Record<string, number>>;
};

/** What a rescheduled copy carries beside its envelope, so an older worker reading it sees only the envelope. */
export type Retry = { attempt: number; outageSince?: string | undefined };

/** Service Bus scheduled enqueue (AIV-P0-015); the caller stores the sequence number to cancel it. */
export type Scheduler = {
  schedule(queue: string, envelope: Envelope, at: Date, retry?: Retry): Promise<string>;
  cancel(queue: string, sequenceNumber: string): Promise<void>;
};

export const MAX_DELIVERIES = 10;

/** A handler's answer a redelivery cannot change (an uncited or malformed AI output): dead-lettered on the first delivery. */
export class PermanentFailure extends Error {
  override name = 'PermanentFailure';
  readonly reason: string;
  constructor(reason: string) {
    super(`permanent failure: ${reason}`);
    this.reason = reason;
  }
}

/**
 * Runs at most `max` pieces of work at once; the rest wait their turn, first come first served, holding nothing. The
 * worker gives the handlers marked `holdsWhileCalling` fewer slots than its pool has connections, so a slow model never
 * keeps the last one from the work that calls nothing outside (AIV-P1-552). Once `signal` aborts, the work still waiting
 * is refused, so its messages are abandoned instead of started while the worker stops.
 */
export function limiter(max: number, signal?: AbortSignal) {
  let free = max;
  const waiting: { turn: () => void; refuse: (reason: unknown) => void }[] = [];
  signal?.addEventListener('abort', () => waiting.splice(0).forEach(({ refuse }) => refuse(signal.reason)));
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (free > 0) free--;
    else {
      signal?.throwIfAborted();
      await new Promise<void>((turn, refuse) => waiting.push({ turn, refuse }));
    }
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next.turn();
      else free++;
    }
  };
}

/** How long a model outage waits before the message is tried again, and for how long it is (AIV-P1-424). */
export const MODEL_RETRY_MS = 15 * 60_000;
export const MODEL_RETRY_WINDOW_MS = 6 * 60 * 60_000;

/** `AiUnavailable` that a later call may answer (a timeout, an open circuit), read by shape: db does not know `@credalent/ai`. */
export const isModelOutage = (error: unknown): boolean =>
  error instanceof Error && error.name === 'AiUnavailable' && 'transient' in error && error.transient === true;

type Outcome = 'handled' | 'failed' | 'outage' | { invalid: string };
type Settlement =
  { action: 'complete' } | { action: 'abandon'; delayMs: number } | { action: 'deadLetter'; reason: string };

/** The retry and dead-letter decision table (AIV-P0-015). */
export function decide(outcome: Exclude<Outcome, 'outage'>, deliveryCount: number): Settlement {
  if (outcome === 'handled') return { action: 'complete' };
  if (outcome !== 'failed') return { action: 'deadLetter', reason: outcome.invalid };
  if (deliveryCount >= MAX_DELIVERIES) return { action: 'deadLetter', reason: 'max deliveries' };
  return { action: 'abandon', delayMs: Math.min(backoffMs(deliveryCount), 30_000) };
}

const deadLettered = meter.createCounter('credalent.worker.dead_lettered', {
  description: 'Messages the worker dead-lettered, per queue',
});

/** Deliveries used by the message and by every copy of it before. */
const used = (delivery: Delivery) => delivery.deliveryCount + (delivery.retry?.attempt ?? 0);

/**
 * The worker's consumer for one queue: parses the envelope, runs each handler for its type once per message id (the
 * inbox row is written in the handler's workspace transaction (a `run` handler's first `write`), so a duplicate delivery is completed without work),
 * and settles by `decide`. Each message is handled in a trace of its own, linked to the span named by the envelope's
 * `correlationId`. A failure never waits in its slot: with a `scheduler` a copy is scheduled and this one completed
 * (a model outage every 15 minutes for 6 hours, using no delivery); without one it is abandoned at once.
 * `drain` resolves when every message in flight is settled.
 */
export function createConsumer(opts: {
  db: Db;
  queue: string;
  handlers: Handler<unknown>[];
  now(): Date;
  /** Redelivers a failed message later (AIV-P1-424). */
  scheduler?: Scheduler | undefined;
  /** Shared by every consumer on `db`; required when a handler is marked `holdsWhileCalling`. */
  slots?: ReturnType<typeof limiter>;
  /**
   * Suspended workspaces (AIV-P2-037): `hold` keeps the message in the database, never on the queue, whose 14-day time
   * to live a suspension may outlast.
   */
  pause?: {
    paused(workspaceId: string): Promise<boolean>;
    hold(queue: string, envelope: Envelope): Promise<void>;
  };
}) {
  const { db, queue, now, scheduler, slots, pause } = opts;
  const unlimited = opts.handlers.find((h) => h.holdsWhileCalling && !slots);
  if (unlimited) throw new Error(`${unlimited.consumer} holds a connection while it calls outside: pass \`slots\``);
  // Every handler of a type runs, each once per message id (AIV-P2-024: intake's stage job and the insights read model
  // both consume DecisionsRecorded.v1). The handlers of one type share one EventDefinition: the first one's parses.
  const handlers = Map.groupBy(opts.handlers, (h) => h.event.type);
  const tracer = trace.getTracer('credalent');
  const inFlight = new Set<Promise<void>>();

  const claim = async (tx: Tx, each: Handler<unknown>, message: Envelope) =>
    (
      await tx
        .insert(each.inbox)
        .values({ consumer: each.consumer, messageId: message.id, workspaceId: message.workspaceId, handledAt: now() })
        .onConflictDoNothing()
        .returning({ messageId: each.inbox.messageId })
    ).length === 1;

  /** One handler for one message: `handle` in a single transaction, or `run` through short ones (AIV-P1-422). */
  async function handleOne(each: Handler<unknown>, payload: unknown, message: Envelope, last: boolean) {
    const scoped = <T>(work: (tx: Tx) => Promise<T>) => withWorkspace(db, message.workspaceId, work);
    if (each.handle)
      return scoped(async (tx) => {
        if (!(await claim(tx, each, message))) throw new AlreadyHandled();
        await each.handle?.(tx, payload, message, { last });
      });
    // A copy that was handled already makes no outside call at all; two copies in flight at once are told apart by the
    // claim in the first write.
    await scoped(async (tx) => {
      const [done] = await tx
        .select({ messageId: each.inbox.messageId })
        .from(each.inbox)
        .where(and(eq(each.inbox.consumer, each.consumer), eq(each.inbox.messageId, message.id)));
      if (done) throw new AlreadyHandled();
    });
    let claimed = false;
    const steps: Steps = {
      read: scoped,
      write: async (work) => {
        const result = await scoped(async (tx) => {
          if (!claimed && !(await claim(tx, each, message))) throw new AlreadyHandled();
          return work(tx);
        });
        claimed = true;
        return result;
      },
    };
    await each.run?.(steps, payload, message, { last });
    // A handler with nothing to store (a coalesced or rescheduled request) is still handled once.
    if (!claimed) await scoped((tx) => claim(tx, each, message));
  }

  async function run(delivery: Delivery): Promise<Outcome> {
    const envelope = envelopeSchema.safeParse(delivery.body);
    if (!envelope.success) return { invalid: 'invalid payload' };
    const forType = handlers.get(envelope.data.type);
    const [handler] = forType ?? [];
    if (!forType || !handler) return { invalid: 'unknown event type' };
    const payload = handler.event.payload.safeParse(envelope.data.payload);
    if (!payload.success) return { invalid: 'invalid payload' };
    const message: Envelope = { ...envelope.data, payload: payload.data };

    // A trace of its own for each message (AIV-P1-165): one server action that adds 30 CVs writes 30 events with one
    // `correlationId`, and each handler's events carried it on, so every line of the day's work shared one trace id.
    // The span that wrote the event is kept as a link, so the action that caused the message is one step away.
    const origin = trace.getSpanContext(
      propagation.extract(ROOT_CONTEXT, { traceparent: message.correlationId ?? undefined }),
    );
    return tracer.startActiveSpan(
      `worker.handle ${message.type}`,
      { root: true, links: origin ? [{ context: origin }] : [] },
      async (span) => {
        // Ids only: telemetry redacts every key not on its allowlist (packages/observability/src/redact.ts). The queue name
        // is checked against its list there; the lag is enqueue to handler start, retries included (AIV-P1-125).
        span.setAttributes({
          'outbox.event_id': message.id,
          'workspace.id': message.workspaceId,
          'credalent.worker.queue': queue,
          ...(delivery.enqueuedAt && {
            'credalent.worker.lag_ms': Math.max(0, now().getTime() - delivery.enqueuedAt.getTime()),
          }),
        });
        try {
          // Each handler in its own transaction, so one's failure never rolls back another's work (its audit entry
          // stays its last statement, AGENTS.md 3.6); a redelivery reruns only the handlers whose inbox row is missing.
          // A transient failure wins over a permanent one: a handler that may yet succeed is retried, not dead-lettered.
          let failed = false;
          let failure: unknown;
          let starved = false;
          let held = false;
          const paused = !!pause && (await pause.paused(message.workspaceId));
          const runsWhilePaused = async (each: Handler<unknown>) =>
            !!each.whilePaused &&
            withWorkspace(db, message.workspaceId, async (tx) => !!(await each.whilePaused?.(tx, payload.data)));
          for (const each of forType) {
            // SAFETY: a suspended workspace's work sends no email and makes no AI call (AIV-P2-037).
            if (paused && !(await runsWhilePaused(each))) {
              held = true;
              continue;
            }
            const work = () => handleOne(each, payload.data, message, isLast(delivery));
            await (each.holdsWhileCalling && slots ? slots(work) : work()).catch((error: unknown) => {
              if (error instanceof AlreadyHandled)
                return log.info({ 'outbox.event_id': message.id }, 'duplicate delivery skipped');
              if (!failed || failure instanceof PermanentFailure) failure = error;
              failed = true;
              starved = error instanceof PoolTimeoutError;
            });
            // The next handler would wait as long on the same full pool; the redelivery runs it (AIV-P1-552).
            if (starved) break;
          }
          if (failed) throw failure;
          // Kept last, so the message is completed only once every handler ran or it is safely held.
          if (held) {
            await pause?.hold(queue, message);
            log.info(
              {
                'outbox.event_id': message.id,
                'workspace.id': message.workspaceId,
                'credalent.worker.outcome': 'workspace_suspended',
              },
              'message held',
            );
          }
          return 'handled';
        } catch (error) {
          span.setStatus({ code: SpanStatusCode.ERROR });
          if (error instanceof PermanentFailure) {
            log.warn({ 'error.type': error.reason, 'outbox.event_id': message.id }, 'message handler rejected');
            return { invalid: error.reason };
          }
          // Retried like a failure, but a duplicate of work still in flight is ordinary (AIV-P2-242).
          if (error instanceof Error && error.name === 'InFlightElsewhere')
            log.info({ 'outbox.event_id': message.id }, 'duplicate delivery waits for the one in flight');
          else log.warn({ err: error, ...dbFields(error), 'outbox.event_id': message.id }, 'message handler failed');
          return isModelOutage(error) ? 'outage' : 'failed';
        } finally {
          span.end();
        }
      },
    );
  }

  const elapsed = (since: string | undefined) => (since ? now().getTime() - Date.parse(since) : 0);
  const isLast = (delivery: Delivery) =>
    used(delivery) >= MAX_DELIVERIES || elapsed(delivery.retry?.outageSince) >= MODEL_RETRY_WINDOW_MS;

  /** A copy of the message at `at`, then this one completed; false when it could not be scheduled. */
  async function later(delivery: Delivery, delayMs: number, retry: Retry): Promise<boolean> {
    const envelope = envelopeSchema.safeParse(delivery.body);
    if (!scheduler || !envelope.success) return false;
    try {
      await scheduler.schedule(queue, envelope.data, new Date(now().getTime() + delayMs), retry);
    } catch (error) {
      log.warn({ err: error, 'outbox.event_id': envelope.data.id }, 'message not rescheduled');
      return false;
    }
    await delivery.complete();
    return true;
  }

  async function settle(delivery: Delivery): Promise<void> {
    const outcome = await run(delivery);
    const outageSince = delivery.retry?.outageSince ?? (outcome === 'outage' ? now().toISOString() : undefined);
    // An outage is not the message's fault: it uses no delivery until the window is over.
    if (outcome === 'outage' && elapsed(outageSince) < MODEL_RETRY_WINDOW_MS) {
      if (await later(delivery, MODEL_RETRY_MS, { attempt: delivery.retry?.attempt ?? 0, outageSince })) return;
    }
    const settlement = decide(outcome === 'outage' ? 'failed' : outcome, used(delivery));
    if (settlement.action === 'complete') return delivery.complete();
    if (settlement.action === 'deadLetter') {
      await delivery.deadLetter(settlement.reason);
      deadLettered.add(1, { queue });
      return;
    }
    if (await later(delivery, settlement.delayMs, { attempt: used(delivery), outageSince })) return;
    await delivery.abandon();
  }

  return {
    handle(delivery: Delivery): Promise<void> {
      const settled = settle(delivery).finally(() => inFlight.delete(settled));
      inFlight.add(settled);
      return settled;
    },
    /** Shutdown: resolves once every message in flight is completed, abandoned or dead-lettered. */
    drain: async () => void (await Promise.allSettled(inFlight)),
  };
}
