import { errorCode, type Envelope } from '@credalent/db';
import { log, meter } from '@credalent/observability';
import type { ServiceBusClient, ServiceBusSender } from '@azure/service-bus';
import { toMessage } from './serviceBus.ts';

const consecutive = meter.createObservableGauge('credalent.outbox.consecutive_failures', {
  description: 'Failed outbox sends in a row; 0 after a success',
});

type Bus = Pick<ServiceBusClient, 'createSender' | 'close'>;
type Open = { bus: Bus; senders: Map<string, ServiceBusSender> };

/** Closes a client and its senders; a close that fails changes nothing, the connection is dropped either way. */
const closeAll = ({ bus, senders }: Open) =>
  Promise.allSettled([...[...senders.values()].map((s) => s.close()), bus.close()]);

/**
 * The relay's Service Bus client and senders. A failed send closes and drops both, so the next attempt opens a fresh
 * AMQP connection (a broken link is never reused); one success resets the failure count. The log line carries the
 * SDK's `code`, the count and the event id, once when failures start or the code changes, at the threshold, and on
 * recovery; never the SDK's message or the envelope (AGENTS.md 1.2). Shutdown aborts the signal: that is not a failure.
 */
export function createOutboxBus(open: () => Bus, unhealthyAfter: number) {
  // Opened on first use, so an `open` that throws is a failed send, not a lost error.
  let current: Open | undefined;
  let failures = 0;
  let lastCode = '';
  consecutive.addCallback((result) => result.observe(failures));
  const live = () => (current ??= { bus: open(), senders: new Map() });
  const senderFor = (queue: string) => {
    const { bus, senders } = live();
    let sender = senders.get(queue);
    if (!sender) senders.set(queue, (sender = bus.createSender(queue)));
    return sender;
  };
  return {
    senderFor,
    async send(queue: string, envelope: Envelope, abortSignal: AbortSignal) {
      try {
        await senderFor(queue).sendMessages(toMessage(envelope), { abortSignal });
        if (failures > 0) log.info({ 'outbox.failures': failures }, 'outbox send recovered');
        failures = 0;
        lastCode = '';
      } catch (error) {
        if (abortSignal.aborted) throw error;
        const code = errorCode(error);
        failures++;
        if (failures === 1 || code !== lastCode || failures === unhealthyAfter) {
          log.warn({ code, 'outbox.failures': failures, 'outbox.event_id': envelope.id }, 'outbox send failed');
        }
        lastCode = code;
        const old = current;
        current = undefined;
        // Not awaited: the SDK's close waits without a limit on a broken link's lock, which stopped the relay loop for good.
        // shortcut: a close that never settles keeps its connection until the worker restarts; bound it if they add up.
        if (old) void closeAll(old);
        throw error;
      }
    },
    unhealthy: () => failures >= unhealthyAfter,
    close: async () => void (current && (await closeAll(current))),
  };
}
