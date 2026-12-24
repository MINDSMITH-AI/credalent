import { describe, expect, it } from 'vitest';
import { monthIn, overageOf } from './meter.ts';

describe('monthIn', () => {
  it('puts 31 Dec 21:30 UTC in January for a workspace in Asia/Dubai, and in December in UTC', () => {
    const at = new Date('2026-12-31T21:30:00Z');
    expect(monthIn(at, 'Asia/Dubai')).toBe('2027-01');
    expect(monthIn(at, 'UTC')).toBe('2026-12');
  });

  it('turns at local midnight, not before', () => {
    expect(monthIn(new Date('2026-11-30T19:59:59.999Z'), 'Asia/Dubai')).toBe('2026-11');
    expect(monthIn(new Date('2026-11-30T20:00:00.000Z'), 'Asia/Dubai')).toBe('2026-12');
  });
});

describe('overageOf', () => {
  const price = { amountMinor: 400, currency: 'AED' } as const;
  // SAFETY: mutation check: returned a price for a quota with no `overage` -> the "sells none" lines failed
  it('is the quota and the plan’s own price only where the plan in force sells overage', () => {
    expect(overageOf({ kind: 'quota', value: 500, source: 'plan', overage: price })).toEqual({ quota: 500, price });
    expect(overageOf({ kind: 'quota', value: 0, source: 'override', overage: price })).toEqual({ quota: 0, price });
    // A plan that sells none: the work waits at the quota, and what runs anyway owes nothing.
    expect(overageOf({ kind: 'quota', value: 500, source: 'plan' })).toBeNull();
    expect(overageOf({ kind: 'quota', value: 'unlimited', source: 'plan' })).toBeNull();
    // No plan holds one, or the pilot: nothing is ever overage.
    expect(overageOf({ kind: 'on', source: 'pilot' })).toBeNull();
    expect(overageOf({ kind: 'on', source: 'no-default' })).toBeNull();
    expect(overageOf(undefined)).toBeNull();
  });
});
