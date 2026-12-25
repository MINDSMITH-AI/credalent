import type { Envelope } from '@credalent/db';
import { log } from '@credalent/observability';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOutboxBus } from './outboxBus.ts';

// AIV-P1-706: synthetic envelope and a scripted fake Service Bus; no data involved.
const signal = new AbortController().signal;
const envelope = {
  id: 'e1',
  type: 'T.v1',
  workspaceId: 'w1',
  occurredAt: '2026-01-01T00:00:00Z',
  payload: {},
} as Envelope;
const secret = 'secret@example.com sb://ns.servicebus.windows.net';

/** `outcomes` is consumed one per send: an error to throw, or undefined to succeed. */
function script(outcomes: (Error | undefined)[]) {
  const senders: { sendMessages: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }[] = [];
  const clients: { close: ReturnType<typeof vi.fn> }[] = [];
  const open = vi.fn(() => {
    const client = {
      close: vi.fn(async () => {}),
      createSender: () => {
        const sender = {
          sendMessages: vi.fn(async () => {
            const outcome = outcomes.shift();
            if (outcome) throw outcome;
          }),
          close: vi.fn(async () => {}),
        };
        senders.push(sender);
        return sender;
      },
    };
    clients.push(client);
    return client as never;
  });
  return { open, senders, clients };
}
const failure = (code = 'ConnectionLost') => Object.assign(new Error(secret), { code });

afterEach(() => vi.restoreAllMocks());

describe('outbox bus', () => {
  // SAFETY: mutation check: dropped `current = undefined` (kept the broken client) -> this test failed
  it('uses a new client and sender for the next send on the same bus, and closes the broken ones', async () => {
    const f = script([failure(), undefined]);
    const bus = createOutboxBus(f.open, 5);
    await expect(bus.send('q', envelope, signal)).rejects.toThrow();
    await bus.send('q', envelope, signal);
    expect(f.open).toHaveBeenCalledTimes(2);
    expect(f.senders).toHaveLength(2);
    expect(f.senders[0]?.close).toHaveBeenCalled();
    expect(f.clients[0]?.close).toHaveBeenCalled();
    expect(f.senders[1]?.sendMessages).toHaveBeenCalledOnce();
  });

  // AIV-P1-579: on test the close of a timed-out client never settled, and nothing was relayed until the next deploy.
  // SAFETY: mutation check: awaited `closeAll(old)` again -> this test failed (timed out)
  it('a broken client whose close never settles does not hold up the next send', async () => {
    const f = script([failure('ServiceTimeout'), undefined]);
    const bus = createOutboxBus(f.open, 5);
    bus.senderFor('q');
    f.senders[0]?.close.mockReturnValue(new Promise(() => {}));
    f.clients[0]?.close.mockReturnValue(new Promise(() => {}));
    await expect(bus.send('q', envelope, signal)).rejects.toThrow();
    await bus.send('q', envelope, signal);
    expect(f.senders[1]?.sendMessages).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: replaced `failures >= unhealthyAfter` with `false` -> this test failed
  it('is unhealthy after N consecutive failures, and one success resets', async () => {
    const f = script([failure(), failure(), failure(), undefined]);
    const bus = createOutboxBus(f.open, 3);
    for (let i = 0; i < 2; i++) await expect(bus.send('q', envelope, signal)).rejects.toThrow();
    expect(bus.unhealthy()).toBe(false);
    await expect(bus.send('q', envelope, signal)).rejects.toThrow();
    expect(bus.unhealthy()).toBe(true);
    await bus.send('q', envelope, signal);
    expect(bus.unhealthy()).toBe(false);
  });

  it('one failure then a success stays healthy', async () => {
    const bus = createOutboxBus(script([failure(), undefined]).open, 5);
    await expect(bus.send('q', envelope, signal)).rejects.toThrow();
    await bus.send('q', envelope, signal);
    expect(bus.unhealthy()).toBe(false);
  });

  // SAFETY: mutation check: logged `{ err: error }` instead of the code -> this test failed
  it('logs the code, count and event id once per change, never the message', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
    const info = vi.spyOn(log, 'info').mockImplementation(() => {});
    const bus = createOutboxBus(script([failure(), failure(), failure('Other'), undefined]).open, 5);
    for (let i = 0; i < 3; i++) await expect(bus.send('q', envelope, signal)).rejects.toThrow();
    await bus.send('q', envelope, signal);
    expect(warn.mock.calls).toEqual([
      [{ code: 'ConnectionLost', 'outbox.failures': 1, 'outbox.event_id': 'e1' }, 'outbox send failed'],
      [{ code: 'Other', 'outbox.failures': 3, 'outbox.event_id': 'e1' }, 'outbox send failed'],
    ]);
    expect(info.mock.calls).toEqual([[{ 'outbox.failures': 3 }, 'outbox send recovered']]);
    expect(JSON.stringify([...warn.mock.calls, ...info.mock.calls])).not.toContain('example.com');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('servicebus');
  });

  it('a shutdown abort is not a failure: no count, no recreate', async () => {
    const f = script([failure()]);
    const bus = createOutboxBus(f.open, 1);
    const stopped = AbortSignal.abort();
    await expect(bus.send('q', envelope, stopped)).rejects.toThrow();
    expect(bus.unhealthy()).toBe(false);
    expect(f.open).toHaveBeenCalledOnce();
    expect(f.senders[0]?.close).not.toHaveBeenCalled();
  });

  it('an open that throws surfaces as a failed send and the next send tries again', async () => {
    let calls = 0;
    const good = script([undefined]);
    const open = () => {
      if (++calls === 1) throw failure('Down');
      return good.open();
    };
    const bus = createOutboxBus(open, 5);
    await expect(bus.send('q', envelope, signal)).rejects.toMatchObject({ code: 'Down' });
    await bus.send('q', envelope, signal);
    expect(bus.unhealthy()).toBe(false);
  });
});
