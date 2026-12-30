import { expect, it } from 'vitest';
import { gulfDay } from './gulfDay.ts';

it('starts the Gulf day at 20:00 UTC', () => {
  expect(gulfDay(new Date('2026-12-17T19:59:59.999Z'))).toBe('2026-12-17');
  expect(gulfDay(new Date('2026-12-17T20:00:00.000Z'))).toBe('2026-12-18');
  expect(gulfDay(new Date('2026-12-18T00:00:00.000Z'))).toBe('2026-12-18');
});
