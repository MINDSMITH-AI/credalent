// The Service Bus side of the worker host (AIV-P0-015): the message shape, scheduled enqueue, and the adapter from a
// received message to the consumer's Delivery. The consumer logic itself is SDK-free (@credalent/db/consumer).
import type { Delivery, Retry, Scheduler } from '@credalent/db/consumer';
import type { Envelope } from '@credalent/db';
import { envelopeSchema } from '@credalent/db';
import { log } from '@credalent/observability';
import type {
  ServiceBusClient,
  ServiceBusReceivedMessage,
  ServiceBusReceiver,
  ServiceBusSender,
} from '@azure/service-bus';
import Long from 'long';

/** The envelope as a Service Bus message; `messageId` is the event id, which the consumer's inbox deduplicates on. */
export const toMessage = (envelope: Envelope) => ({
  messageId: envelope.id,
  body: envelope,
  contentType: 'application/json',
  subject: envelope.type,
});

/**
 * A copy the consumer scheduled: its own message id, so duplicate detection (a later tier) never drops it; the inbox
 * still knows the envelope's.
 */
const retryMessage = (envelope: Envelope, at: Date, retry: Retry) => ({
  ...toMessage(envelope),
  messageId: `${envelope.id}:${at.getTime()}`,
  applicationProperties: {
    retryAttempt: retry.attempt,
    ...(retry.outageSince && { outageSince: retry.outageSince }),
  },
});

const retryOf = ({ applicationProperties: props }: ServiceBusReceivedMessage): Retry | undefined => {
  const { retryAttempt, outageSince } = props ?? {};
  if (typeof retryAttempt !== 'number') return undefined;
  return { attempt: retryAttempt, outageSince: typeof outageSince === 'string' ? outageSince : undefined };
};

/** Scheduled enqueue: not delivered before `at`; the returned sequence number cancels it. */
export function createScheduler(senderFor: (queue: string) => ServiceBusSender): Scheduler {
  return {
    async schedule(queue, envelope, at, retry) {
      const parsed = envelopeSchema.parse(envelope);
      const message = retry ? retryMessage(parsed, at, retry) : toMessage(parsed);
      const [sequenceNumber] = await senderFor(queue).scheduleMessages(message, at);
      if (!sequenceNumber) throw new Error('Service Bus returned no sequence number for the scheduled message');
      return sequenceNumber.toString();
    },
    cancel: (queue, sequenceNumber) => senderFor(queue).cancelScheduledMessages(Long.fromString(sequenceNumber)),
  };
}

/**
 * How held work goes back on its queue (AIV-P2-037): as a retry does, so each release has a message id of its own.
 * Attempt 0: it has used no delivery.
 */
export const releaseSender = (scheduler: Scheduler, now: () => Date) => (queue: string, envelope: Envelope) =>
  scheduler.schedule(queue, envelope, now(), { attempt: 0 });

/** A received message as the consumer's Delivery, settled on `receiver`. */
export const toDelivery = (receiver: ServiceBusReceiver, message: ServiceBusReceivedMessage): Delivery => ({
  body: message.body,
  // AMQP counts earlier failed deliveries, so the first delivery reads 0.
  deliveryCount: (message.deliveryCount ?? 0) + 1,
  enqueuedAt: message.enqueuedTimeUtc,
  retry: retryOf(message),
  complete: () => receiver.completeMessage(message),
  abandon: () => receiver.abandonMessage(message),
  // Both fields hold the fixed code, so nothing from the payload or an error message reaches the dead-letter metadata.
  deadLetter: (reason) =>
    receiver.deadLetterMessage(message, { deadLetterReason: reason, deadLetterErrorDescription: reason }),
});

/**
 * Marks a consumer outside `createConsumer` (no outbox envelope, so no envelope workspace transaction) as declared on
 * purpose (AGENTS.md 1.3), or a one-off job the owner runs (no message at all, AIV-P1-182); `reason` says how it scopes
 * itself. The entry-point architecture test refuses an empty one.
 */
export function systemConsumer(
  reason: string,
  handle: (delivery: Delivery) => Promise<void>,
): (delivery: Delivery) => Promise<void>;
export function systemConsumer<T>(reason: string, handle: () => Promise<T>): () => Promise<T>;
export function systemConsumer<T>(_reason: string, handle: T): T {
  return handle;
}

/** The queue of what a person recorded or approved: no AI work waits ahead of it (AIV-P1-424). */
export const DECISIONS_QUEUE = 'decisions';

/** The queue of the events nothing handles yet (apps/backend/worker/src/main.ts, QUEUES). */
export const UNHANDLED_QUEUE = 'candidates';

/**
 * The consumer of `UNHANDLED_QUEUE` (AIV-P1-165): completes each event, so none stays active and unconsumed until its
 * 14-day time to live dead-letters it. Its row stays in its module's outbox, marked sent: the relay never resends a sent
 * row, so a consumer a later ticket adds (AIV-P3-008) needs a replay. A body that is not an envelope is dead-lettered.
 */
export async function acknowledgeUnhandled(delivery: Delivery): Promise<void> {
  const envelope = envelopeSchema.safeParse(delivery.body);
  if (!envelope.success) return delivery.deadLetter('invalid payload');
  log.info({ 'outbox.event_id': envelope.data.id }, 'event with no handler completed');
  await delivery.complete();
}

/** Messages one receiver handles at once. More are in flight than the worker has connections: `slots` in main.ts. */
export const MAX_CONCURRENT_CALLS = 4;

/**
 * How long the SDK keeps renewing a message's lock (AIV-P1-422). The queues lock for one minute; the SDK's own default
 * of 5 minutes is shorter than a CV parse that retries three times at 90 seconds a call with its back-off, and a
 * message whose lock lapses is redelivered while its first copy still runs.
 */
export const MAX_LOCK_RENEWAL_MS = 15 * 60_000;

/** A receiver on `queue` that renews each message's lock for `MAX_LOCK_RENEWAL_MS`. */
export const openReceiver = (bus: Pick<ServiceBusClient, 'createReceiver'>, queue: string) =>
  bus.createReceiver(queue, { maxAutoLockRenewalDurationInMs: MAX_LOCK_RENEWAL_MS });

/** Streams `receiver`'s messages to `handle`, settling manually; close the returned subscription to stop receiving. */
export const subscribe = (receiver: ServiceBusReceiver, handle: (delivery: Delivery) => Promise<void>) =>
  receiver.subscribe(
    {
      processMessage: (message) => handle(toDelivery(receiver, message)),
      processError: async ({ error, errorSource, entityPath }) =>
        log.error({ err: error, area: errorSource, 'messaging.destination': entityPath }, 'service bus receive failed'),
    },
    { autoCompleteMessages: false, maxConcurrentCalls: MAX_CONCURRENT_CALLS },
  );
