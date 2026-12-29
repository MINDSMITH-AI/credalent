import { describe, expect, it } from 'vitest';
import { fitFileName, RENEW_WITHIN_MS, renewalDue } from './outlook.ts';

const now = new Date('2026-12-30T05:00:00.000Z');
const inMs = (ms: number) => new Date(now.getTime() + ms);

describe('renewal', () => {
  it('is due with less than a day left, when lapsed, and when there is none', () => {
    expect([
      renewalDue(null, now),
      renewalDue(inMs(-1), now),
      renewalDue(inMs(RENEW_WITHIN_MS - 1), now),
      renewalDue(inMs(RENEW_WITHIN_MS), now),
    ]).toEqual([true, true, true, false]);
  });
});

describe('a long file name', () => {
  it('keeps its extension within 255 characters, and an empty one gets a name', () => {
    expect(fitFileName(`${'a'.repeat(300)}.pdf`)).toBe(`${'a'.repeat(251)}.pdf`);
    expect(fitFileName('  ')).toBe('attachment');
  });
});
