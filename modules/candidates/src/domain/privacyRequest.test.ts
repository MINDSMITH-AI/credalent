import { describe, expect, it } from 'vitest';
import { privacyDue, privacyLapses, privacyTokenHash, statusAt } from './privacyRequest.ts';

const asked = new Date('2026-11-02T10:00:00Z');

describe('privacy request rules (AIV-P5-061)', () => {
  it('is due 30 days and lapses 14 days after it was asked', () => {
    expect(privacyDue(asked).toISOString()).toBe('2026-12-02T10:00:00.000Z');
    expect(privacyLapses(asked).toISOString()).toBe('2026-11-16T10:00:00.000Z');
  });

  it('only a waiting request lapses, from the moment its date is reached', () => {
    const lapses = privacyLapses(asked);
    expect(statusAt('waiting', lapses, new Date(lapses.getTime() - 1))).toBe('waiting');
    expect(statusAt('waiting', lapses, lapses)).toBe('lapsed');
    expect(statusAt('verified', lapses, new Date('2027-01-01'))).toBe('verified');
  });

  it('stores a hash, not the token', () => {
    expect(privacyTokenHash('abc')).toMatch(/^[0-9a-f]{64}$/);
  });
});
