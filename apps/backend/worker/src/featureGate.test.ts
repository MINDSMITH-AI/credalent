import type { EntitlementAnswer } from '@credalent/billing';
import type { Handler, Steps } from '@credalent/db/consumer';
import type { Envelope } from '@credalent/db/outbox';
import { log } from '@credalent/observability';
import { describe, expect, it, vi } from 'vitest';
import { createFeatureGate, HOLD_MS } from './featureGate.ts';

// AIV-P5-043: the worker guard's decision. Synthetic opaque ids.
const envelope: Envelope = {
  id: '0190d4a2-0000-7000-8000-00000000e001',
  type: 'EvidenceMappingRequested.v1',
  workspaceId: '0190d4a2-0000-7000-8000-0000000000a1',
  occurredAt: '2027-01-15T09:00:00.000Z',
  payload: {},
  correlationId: null,
};
const now = new Date('2027-01-15T10:00:00.000Z');

function setup(answer: EntitlementAnswer, style: 'run' | 'handle') {
  const inner = vi.fn(async () => {});
  const check = vi.fn(async () => answer);
  const later = vi.fn(async () => '1');
  const gate = createFeatureGate({
    entitlements: { check },
    used: { 'evidence.checks': async () => 500 },
    later,
    now: () => now,
  });
  const handler = { event: {}, inbox: {}, consumer: 'x', [style]: inner } as unknown as Handler<object>;
  const held = gate.hold(handler, 'evidence.checks');
  const deliver = () =>
    held.run
      ? held.run({} as Steps, {}, envelope)
      : held.handle({} as Parameters<NonNullable<typeof held.handle>>[0], {}, envelope);
  return { inner, check, later, deliver };
}

describe.each(['run', 'handle'] as const)('a held handler (%s)', (style) => {
  it('runs when the workspace may start the work, told nothing about the plan', async () => {
    const { inner, check, later, deliver } = setup('allowed', style);
    await deliver();
    expect(check).toHaveBeenCalledWith(envelope.workspaceId, 'evidence.checks', 500);
    expect(inner).toHaveBeenCalledOnce();
    expect(inner.mock.calls[0]).not.toContain('allowed');
    expect(later).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: ran the handler whatever the answer -> this test failed
  it('at the quota does nothing now and comes back later as a new message, logging ids and the key only', async () => {
    const info = vi.spyOn(log, 'info').mockImplementation(() => undefined);
    const { inner, later, deliver } = setup('quota_reached', style);
    await deliver();
    expect(inner).not.toHaveBeenCalled();
    const [again, at] = later.mock.calls[0] as unknown as [Envelope, Date];
    expect(again).toEqual({ ...envelope, id: expect.not.stringMatching(envelope.id) });
    expect(at).toEqual(new Date(now.getTime() + HOLD_MS));
    expect(info).toHaveBeenCalledExactlyOnceWith(
      { 'outbox.event_id': envelope.id, 'workspace.id': envelope.workspaceId, key: 'evidence.checks' },
      'work held for a feature limit',
    );
    info.mockRestore();
  });
});
