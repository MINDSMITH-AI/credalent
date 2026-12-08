import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = join(import.meta.dirname, '..', '..', '..');

// AIV-P1-353: a date a person reads is formatted by @credalent/i18n (named tokens, an explicit zone), never by an ad-hoc
// Intl.DateTimeFormat or toLocale*String. Intl.DateTimeFormat stays only where it does zone arithmetic on a machine
// value (a YYYY-MM-DD day key, an hour), never text for a person.
export const ARITHMETIC = new Set([
  'apps/web/src/features/desk/domain/desk.ts',
  'apps/web/src/features/interviews/domain/calendar.ts',
  'apps/web/src/features/interviews/domain/interviews.ts',
  'apps/web/src/features/interviews/domain/schedule.ts',
  'apps/web/src/features/mcp/domain/assessment.ts',
]);
const AD_HOC = /toLocale(Date|Time)?String\(|Intl\.DateTimeFormat\(/;

const sources = execFileSync('git', ['ls-files', 'apps/web/src', 'packages/ui/src'], {
  cwd: repoRoot,
  encoding: 'utf8',
})
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.includes('/generated/'));

const uses = (file: string) => AD_HOC.test(readFileSync(join(repoRoot, file), 'utf8'));

describe('one date formatter (AIV-P1-353)', () => {
  // SAFETY: mutation check: added new Date().toLocaleDateString() to features/ops/domain/audit.ts -> this test failed
  it('no source formats a date for a person outside @credalent/i18n', () => {
    expect(sources.filter((file) => !ARITHMETIC.has(file) && uses(file))).toEqual([]);
  });

  it('every allowed file still needs its exemption', () => {
    expect([...ARITHMETIC].filter((file) => !uses(file))).toEqual([]);
  });
});
