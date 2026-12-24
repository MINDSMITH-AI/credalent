import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gulfTime } from './gulfDay.ts';

// AIV-P1-149: seed.ts plans the demo interviews on the Gulf day, not the UTC day. 20:00 UTC is Gulf midnight.
test('gulfTime plans on the Gulf day of the run', () => {
  const seededAt = new Date('2026-11-26T19:50:00.000Z'); // 23:50 on 26 Nov in the Gulf
  assert.equal(gulfTime(seededAt, 0, '14:00').toISOString(), '2026-11-26T10:00:00.000Z');
  assert.equal(gulfTime(seededAt, -2, '11:00').toISOString(), '2026-11-24T07:00:00.000Z');
  // 00:10 on 27 Nov in the Gulf is still 26 Nov in UTC.
  assert.equal(gulfTime(new Date('2026-11-26T20:10:00.000Z'), 0, '14:00').toISOString(), '2026-11-27T10:00:00.000Z');
});
