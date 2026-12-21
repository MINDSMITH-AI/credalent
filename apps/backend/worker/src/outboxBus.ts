import type { Envelope } from '@credalent/db';
import { log, meter } from '@credalent/observability';
import type { ServiceBusClient, ServiceBusSender } from '@azure/service-bus';
import { toMessage } from './serviceBus.ts';

/** Consecutive failed sends before the worker reports itself unhealthy and the platform restarts it (AIV-P1-706). */
export const OUTBOX_UNHEALTHY_AFTER = 5;

const consecutive = meter.createObservableGauge('credalent.outbox.consecutive_failures', {
  description: 'Failed outbox sends in a row; 0 after a success',
});

type Bus = Pick<ServiceBusClient, 'createSender' | 'close'>;

/**
 * The relay's Service Bus client and senders. A failed send closes and drops both, so the next attempt opens a fresh
 * AMQP connection (a broken link is never reused); one success resets the failure count. Only the SDK's `code` is
 * logged, never its message or the envelope (AGENTS.md 1.2).
 */
export function createOutboxBus(open: () => Bus, unhealthyAfter = OUTBOX_UNHEALTHY_AFTER) {
  let bus = open();
  let senders = new Map<string, ServiceBusSender>();
  let failures = 0;
  consecutive.addCallback((result) => result.observe(failures));
  const senderFor = (queue: string) => {
    let sender = senders.get(queue);
    if (!sender) senders.set(queue, (sender = bus.createSender(queue)));
    return sender;
  };
  const closeAll = async () => {
    const [old, oldBus] = [[...senders.values()], bus];
    await Promise.allSettled([...old.map((s) => s.close()), oldBus.close()]);
  };
  return {
    senderFor,
    async send(queue: string, envelope: Envelope, abortSignal: AbortSignal) {
      try {
        await senderFor(queue).sendMessages(toMessage(envelope), { abortSignal });
        failures = 0;
      } catch (error) {
        failures++;
        const code = (error as { code?: unknown }).code;
        log.warn({ code: typeof code === 'string' ? code : 'unknown' }, 'outbox bus recreated');
        const old = { bus, senders };
        [bus, senders] = [open(), new Map()];
        await Promise.allSettled([...old.senders.values()].map((s) => s.close()).concat(old.bus.close()));
        throw error;
      }
    },
    unhealthy: () => failures >= unhealthyAfter,
    close: closeAll,
  };
}
