import type { EntitlementAnswer } from '@credalent/billing';
import type { Handler, Steps } from '@credalent/db/consumer';
import { envelopeSchema, type Envelope } from '@credalent/db/outbox';
import { log } from '@credalent/observability';
import { describe, expect, it, vi } from 'vitest';
import { createFeatureGate, firstEvidenceCheck, HOLD_MS, remindable } from './featureGate.ts';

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
      { 'outbox.event_id': envelope.id, 'workspace.id': envelope.workspaceId, code: 'evidence.checks' },
      'work held for a feature limit',
    );
    info.mockRestore();
  });
});

/** A handler held at the quota, with the `later` given: how its delivery goes, and what it records as lost. */
const heldWith = (later: (copy: Envelope, at: Date) => Promise<unknown>) => {
  const lost = vi.fn(async () => {});
  const gate = createFeatureGate({
    entitlements: { check: async () => 'quota_reached' as const },
    used: {},
    later,
    now: () => now,
  });
  const handler = { event: {}, inbox: {}, consumer: 'x', run: vi.fn() } as unknown as Handler<object>;
  const held = gate.hold(handler, 'evidence.checks', { lost });
  return { lost, deliver: async (last: boolean) => held.run?.({} as Steps, {}, envelope, { last }) };
};

describe('a held handler and the message that could not be scheduled (AIV-P5-043)', () => {
  // SAFETY: mutation check: gave each copy a random id -> this test failed
  it('a redelivery schedules the same copy, so it is handled once', async () => {
    const later = vi.fn(async (_copy: Envelope) => '1');
    const { deliver } = heldWith(later);
    await deliver(false);
    await deliver(false);
    const [first, second] = later.mock.calls.map(([copy]) => copy.id);
    expect(first).toBe(second);
    expect(envelopeSchema.safeParse(later.mock.calls[0]?.[0]).success).toBe(true);
  });

  // SAFETY: mutation check: removed the `lost` call -> this test failed
  it('records it only on the last delivery, and still throws', async () => {
    const { lost, deliver } = heldWith(async () => Promise.reject(new Error('Service Bus down')));
    await expect(deliver(false)).rejects.toThrow('Service Bus down');
    expect(lost).not.toHaveBeenCalled();
    await expect(deliver(true)).rejects.toThrow('Service Bus down');
    expect(lost).toHaveBeenCalledExactlyOnceWith(envelope.workspaceId, {});
  });
});

describe('the shortlist reminders (AIV-P5-043)', () => {
  // SAFETY: mutation check: removed the per-workspace try -> this test failed
  it('asks one active workspace at a time, keeps those with the client page, and survives one that cannot be read', async () => {
    let open = 0;
    const check = vi.fn(async (workspaceId: string) => {
      expect(++open).toBe(1);
      await Promise.resolve();
      open -= 1;
      if (workspaceId === 'broken') throw new Error('timeout');
      return workspaceId === 'locked' ? ('feature_not_in_plan' as const) : ('allowed' as const);
    });
    const gate = createFeatureGate({ entitlements: { check }, used: {}, later: vi.fn(), now: () => now });
    vi.spyOn(log, 'info').mockImplementation(() => undefined);
    vi.spyOn(log, 'error').mockImplementation(() => undefined);
    const workspaces = ['a', 'broken', 'locked', 'b'].map((id) => ({ id, status: 'active' }));
    expect(await remindable(gate, [...workspaces, { id: 'off', status: 'suspended' }])).toEqual(['a', 'b']);
    vi.restoreAllMocks();
  });
});

const holds = (applied: boolean, checked: boolean, counted: boolean, match?: true) =>
  firstEvidenceCheck({
    applicationOf: async () => (applied ? { id: 'a', receivedAt: now } : null),
    checkedSince: async () => checked,
    counted: async () => counted,
  })(envelope.workspaceId, { candidateId: 'c', jobId: 'j', ...(match && { match }) });

describe('which mappings the quota holds (owner, 23 Dec 2026)', () => {
  it("an application's first check only: never a re-run, a talent-match run or someone who did not apply", async () => {
    expect(await holds(true, false, false)).toBe(true);
    // Checked before the meter existed.
    expect(await holds(true, true, false)).toBe(false);
    expect(await holds(true, false, true)).toBe(false);
    expect(await holds(false, false, false)).toBe(false);
    expect(await holds(true, false, false, true)).toBe(false);
  });
});
