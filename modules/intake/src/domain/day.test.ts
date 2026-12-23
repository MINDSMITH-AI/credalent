import { describe, expect, it } from 'vitest';
import { dayStart } from './day.ts';

const start = (now: string, zone: string) => dayStart(new Date(now), zone).toISOString();

describe('the day boundary in the workspace time zone (AIV-P2-170)', () => {
  it('Dubai is already on the next day at 20:00 UTC', () => {
    expect(start('2026-12-23T19:59:59.999Z', 'Asia/Dubai')).toBe('2026-12-22T20:00:00.000Z');
    expect(start('2026-12-23T20:00:00.000Z', 'Asia/Dubai')).toBe('2026-12-23T20:00:00.000Z');
  });

  it('Riyadh turns an hour later, and UTC at midnight', () => {
    expect(start('2026-12-23T20:30:00.500Z', 'Asia/Riyadh')).toBe('2026-12-22T21:00:00.000Z');
    expect(start('2026-12-23T20:30:00Z', 'UTC')).toBe('2026-12-23T00:00:00.000Z');
  });
});
