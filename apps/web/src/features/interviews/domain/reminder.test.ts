import { expect, it } from 'vitest';
import { reminderTime } from './reminder.ts';

// AIV-P1-312: "Remind me at 17:00" is today's, in the workspace's time zone.
it.each([
  ['2026-12-07T05:00:00.000Z', '2026-12-07T13:00:00.000Z'], // 09:00 in Dubai
  ['2026-12-06T20:30:00.000Z', '2026-12-07T13:00:00.000Z'], // 00:30 in Dubai, already Monday there
  ['2026-12-07T12:59:59.000Z', '2026-12-07T13:00:00.000Z'],
])('at %s it is %s', (now, at) => {
  expect(reminderTime(new Date(now), 'Asia/Dubai')?.toISOString()).toBe(at);
});

it('is not offered from 17:00 on', () => {
  expect(reminderTime(new Date('2026-12-07T13:00:00.000Z'), 'Asia/Dubai')).toBeNull();
  expect(reminderTime(new Date('2026-12-07T18:00:00.000Z'), 'Asia/Dubai')).toBeNull();
});
