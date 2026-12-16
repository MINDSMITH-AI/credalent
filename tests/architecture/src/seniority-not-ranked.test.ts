import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { walk } from './rules.ts';

/**
 * Scenario: Seniority is not a hidden filter (AIV-P1-556). A job's seniority shapes the draft's proposed levels, which a
 * person edits and approves; ranking reads only the approved rubric (AGENTS.md 1.5, 1.6). So no source of the modules that
 * score, rank or explain a ranking (assessment, evidence, assistant) names seniority, and no candidate is excluded or down-ranked for it.
 */
const repo = join(import.meta.dirname, '..', '..', '..');
const readersOfSeniority = (root: string) =>
  ['assessment', 'evidence', 'assistant']
    .flatMap((m) => [...walk(join(root, 'modules', m, 'src'))])
    .filter((path) => path.endsWith('.ts') && /seniority/i.test(readFileSync(path, 'utf8')))
    .map((path) => relative(root, path));

describe('Seniority is not a hidden filter (AIV-P1-556)', () => {
  // SAFETY: mutation check: added a `seniority` export to modules/assessment/src/domain/assess.ts -> this test failed
  it('no scoring or ranking source reads a job’s seniority', () => {
    expect(readersOfSeniority(repo)).toEqual([]);
  });
});
