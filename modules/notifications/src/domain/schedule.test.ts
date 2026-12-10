import { describe, expect, it } from 'vitest';
import { tomorrowMorning } from './schedule.ts';

// AIV-P2-075: "Tomorrow at 09:00, Gulf time" from the injected clock, in the workspace's zone.
describe('tomorrowMorning', () => {
  it.each([
    // The ticket's scenario: 18 Nov 2026, 21:40 Gulf time.
    ['2026-11-18T17:40:00.000Z', 'Asia/Dubai', '2026-11-19T05:00:00.000Z'],
    // Just before and just after 09:00 there: still tomorrow, as the option says.
    ['2026-11-18T04:59:00.000Z', 'Asia/Dubai', '2026-11-19T05:00:00.000Z'],
    ['2026-11-18T05:01:00.000Z', 'Asia/Dubai', '2026-11-19T05:00:00.000Z'],
    // After midnight in Dubai but still the 18th in UTC: tomorrow is the 20th there.
    ['2026-11-18T20:30:00.000Z', 'Asia/Dubai', '2026-11-20T05:00:00.000Z'],
    // A non-Gulf zone: Riyadh is UTC+3.
    ['2026-11-18T17:40:00.000Z', 'Asia/Riyadh', '2026-11-19T06:00:00.000Z'],
    // London across its clock change (Sun 29 Mar 2026): 09:00 BST is 08:00 UTC.
    ['2026-03-28T22:00:00.000Z', 'Europe/London', '2026-03-29T08:00:00.000Z'],
    // A month and year end.
    ['2026-12-31T12:00:00.000Z', 'Asia/Dubai', '2027-01-01T05:00:00.000Z'],
  ])('at %s in %s it is %s', (now, zone, expected) => {
    expect(tomorrowMorning(new Date(now), zone).toISOString()).toBe(expected);
  });
});
