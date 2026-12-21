import type { Envelope } from '@credalent/db';
import { describe, expect, it, vi } from 'vitest';
import { createOutboxBus } from './outboxBus.ts';

// AIV-P1-706: synthetic envelope and fake Service Bus; no data involved.
const signal = new AbortController().signal;
const envelope = {
  id: 'e1',
  type: 'T.v1',
  workspaceId: 'w1',
  occurredAt: '2026-01-01T00:00:00Z',
  payload: {},
} as Envelope;

function fakeBus() {
  const buses: {
    sender: { sendMessages: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
    close: ReturnType<typeof vi.fn>;
  }[] = [];
  let broken = true;
  const open = () => {
    const mine = broken;
    const sender = {
      sendMessages: vi.fn(async () => {
        if (mine && broken) throw Object.assign(new Error('secret@example.com'), { code: 'ConnectionLost' });
      }),
      close: vi.fn(async () => {}),
    };
    const bus = { sender, close: vi.fn(async () => {}), createSender: () => sender };
    buses.push(bus);
    return bus as never;
  };
  return { open, buses, heal: () => (broken = false) };
}

describe('outbox bus', () => {
  // SAFETY: mutation check: removed the recreate (kept the old client after a failure) -> this test failed
  it('opens a new client and sender after a failed send, and sends on it', async () => {
    const f = fakeBus();
    const bus = createOutboxBus(f.open);
    await expect(bus.send('q', envelope, signal)).rejects.toThrow();
    expect(f.buses).toHaveLength(2);
    expect(f.buses[0]?.close).toHaveBeenCalled();
    f.heal();
    const next = createOutboxBus(f.open);
    await next.send('q', envelope, signal);
    expect(f.buses.at(-1)?.sender.sendMessages).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: removed the threshold comparison (always false) -> this test failed
  it('is unhealthy after N consecutive failures; one success resets', async () => {
    const f = fakeBus();
    const bus = createOutboxBus(f.open, 3);
    for (let i = 0; i < 2; i++) await bus.send('q', envelope, new AbortController().signal).catch(() => {});
    expect(bus.unhealthy()).toBe(false);
    await bus.send('q', envelope, new AbortController().signal).catch(() => {});
    expect(bus.unhealthy()).toBe(true);
    f.heal();
    await bus.send('q', envelope, new AbortController().signal).catch(() => {}); // new client opened while broken was true at open time: still fails once
    await bus.send('q', envelope, signal);
    expect(bus.unhealthy()).toBe(false);
  });

  it('one failure followed by a success stays healthy', async () => {
    const f = fakeBus();
    const bus = createOutboxBus(f.open);
    await bus.send('q', envelope, new AbortController().signal).catch(() => {});
    f.heal();
    await bus.send('q', envelope, new AbortController().signal).catch(() => {});
    await bus.send('q', envelope, signal);
    expect(bus.unhealthy()).toBe(false);
  });
});
