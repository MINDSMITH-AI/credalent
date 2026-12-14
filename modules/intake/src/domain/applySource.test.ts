import { expect, it } from 'vitest';
import { normalizeApplySource } from './application.ts';

// SAFETY: mutation check: `value === 'linkedin'` replaced by `typeof value === 'string' ? value : ...` -> the unsupported-value rows failed (an arbitrary string was kept)
it.each([
  ['linkedin', 'linkedin'],
  ['careers_page', 'careers_page'],
  [undefined, 'careers_page'],
  ['LinkedIn', 'careers_page'],
  ['referral', 'careers_page'],
  [['linkedin', 'linkedin'], 'careers_page'],
  [{ x: 1 }, 'careers_page'],
  ['linkedin ', 'careers_page'],
])('source %j is recorded as %s', (given, recorded) => {
  expect(normalizeApplySource(given)).toBe(recorded);
});
