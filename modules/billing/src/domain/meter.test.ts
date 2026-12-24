import { describe, expect, it } from 'vitest';
import { monthIn, quotaOf } from './meter.ts';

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

describe('quotaOf', () => {
  it('is the number only for a held monthly quota', () => {
    expect(quotaOf({ kind: 'quota', value: 500, source: 'plan' })).toBe(500);
    expect(quotaOf({ kind: 'quota', value: 0, source: 'override' })).toBe(0);
    expect(quotaOf({ kind: 'quota', value: 'unlimited', source: 'plan' })).toBeNull();
    // No plan holds one, or the pilot: nothing is ever overage.
    expect(quotaOf({ kind: 'on', source: 'pilot' })).toBeNull();
    expect(quotaOf({ kind: 'on', source: 'no-default' })).toBeNull();
    expect(quotaOf(undefined)).toBeNull();
  });
});
