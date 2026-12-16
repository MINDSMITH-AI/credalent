import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { walk } from './rules.ts';

/**
 * Scenario: Seniority is not a hidden filter (AIV-P1-556). A job's seniority shapes the draft's proposed levels, which a
 * person edits and approves; ranking reads only the approved rubric (AGENTS.md 1.5, 1.6). So no assessment source (the
 * module that scores and ranks) names seniority, and no candidate is excluded or down-ranked for it.
 */
const repo = join(import.meta.dirname, '..', '..', '..');
const readersOfSeniority = (root: string) =>
  [...walk(join(root, 'modules', 'assessment', 'src'))]
    .filter((path) => path.endsWith('.ts') && /seniority/i.test(readFileSync(path, 'utf8')))
    .map((path) => relative(root, path));

describe('Seniority is not a hidden filter (AIV-P1-556)', () => {
  // SAFETY: mutation check: added a `seniority` export to modules/assessment/src/domain/assess.ts -> this test failed
  it('no assessment source reads a job’s seniority', () => {
    expect(readersOfSeniority(repo)).toEqual([]);
  });
});
