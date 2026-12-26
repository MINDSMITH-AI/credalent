import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIXED_LIMITS } from './fixedLimits.ts';

describe('FIXED_LIMITS (AIV-P1-745)', () => {
  it('holds the reference, scorecard-note and portal-note limits, word for word', () => {
    expect([...FIXED_LIMITS]).toEqual(
      expect.arrayContaining([
        "One person's account, noted by the recruiter; it does not show the work itself.",
        'One interviewer saw this in the interview. Not checked by a second source.',
        'The candidate’s own account: there is nothing to inspect behind it yet.',
      ]),
    );
  });

  it('no limit sentence is declared under application/, where it could not be listed', () => {
    const application = new URL('../application/', import.meta.url);
    const declaring = readdirSync(application, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .filter((file) => /const \w*LIMIT\w*\s*=\s*["'`]/.test(readFileSync(new URL(file, application), 'utf8')));
    expect(declaring).toEqual([]);
  });
});
