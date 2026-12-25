import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { coverage, declarations, declaredIn, type Tagged } from './coverage.ts';
import { loadGolden, scenarios, type Scenario } from './golden.ts';

// AIV-P1-536: the grid (coverage.ts) of the real golden set; since AIV-P1-537 filled the last cell, nothing else
// explains an empty cell.

const golden = loadGolden(import.meta.dirname);
const declared = declaredIn(import.meta.dirname);
const one = (covers?: Scenario[]): Tagged => new Map([['evidence.parseCv', [{ id: 'a', covers }]]]);
const allMarked = (except: Scenario[]) => ({
  'evidence.parseCv': Object.fromEntries(
    scenarios.filter((s) => !except.includes(s)).map((s) => [s, { notApplicable: 'never sent' }]),
  ),
});

describe('eval coverage grid (AIV-P1-536)', () => {
  it('Scenario: The grid prints, and every cell of the real golden set is explained', () => {
    const { grid, problems } = coverage(golden, declared);
    const width = Math.max(...grid.map((r) => r.task.length));
    const cells = grid.flatMap((r) => r.row);
    const count = (value: string) => cells.filter((c) => c === value).length;
    // Not console.log: the default reporter drops it for a passing test, and CI must show the grid.
    process.stdout.write(
      `${[
        ...scenarios.map((s, i) => `${i + 1} ${s}`),
        `${''.padEnd(width)} ${scenarios.map((_, i) => String(i + 1).padStart(4)).join('')}`,
        ...grid.map((r) => `${r.task.padEnd(width)} ${r.row.map((c) => c.padStart(4)).join('')}`),
        `filled ${cells.length - count('n/a') - count('EMPTY')}, n/a ${count('n/a')}`,
      ].join('\n')}\n`,
    );
    expect(grid).toHaveLength(21);
    expect(scenarios).toHaveLength(13);
    expect(problems).toEqual([]);
  });

  // SAFETY: mutation check: the `no case` push in coverage() removed -> this test failed
  it('Scenario: An unexplained empty cell fails', () => {
    const { problems } = coverage(one(['strong-normal']), {
      cases: {},
      cells: allMarked(['strong-normal', 'very-long-input']),
    });
    expect(problems).toEqual(['evidence.parseCv × very long input: no case']);
  });

  // SAFETY: mutation check: allowed `gap` in the cell schema again -> this test failed
  it('AIV-P1-537: a known gap no longer explains an empty cell', () => {
    const cells = { 'jobs.detectDomain': { 'injection-reference': { gap: 'AIV-P1-537' } } };
    expect(declarations.safeParse({ cases: {}, cells }).success).toBe(false);
  });

  it('Scenario: Not applicable needs a reason', () => {
    const parsed = declarations.safeParse({
      cases: {},
      cells: { 'jobs.detectDomain': { 'injection-reference': { notApplicable: '' } } },
    });
    expect(parsed.success).toBe(false);
    expect(JSON.stringify(parsed.error?.issues)).toContain('not applicable needs a reason');
  });

  it('a covered cell must lose its not-applicable mark, whether the case or coverage.yaml tags it', () => {
    const cells = allMarked([]);
    const covered = ['evidence.parseCv × contradiction: marked not applicable but a case covers it: remove the mark'];
    expect(coverage(one(['contradiction']), { cases: {}, cells }).problems).toEqual(covered);
    expect(coverage(one(), { cases: { 'evidence.parseCv': { a: ['contradiction'] } }, cells }).problems).toEqual(
      covered,
    );
  });

  it('fails on a tag for a case that does not exist', () => {
    const { problems } = coverage(one(), {
      cases: { 'evidence.parseCv': { gone: ['abstain'] } },
      cells: allMarked([]),
    });
    expect(problems).toEqual(['coverage.yaml names no such case: evidence.parseCv/gone']);
  });

  it('Scenario: An unknown tag fails, naming the case and the allowed tags', () => {
    const dir = mkdtempSync(join(tmpdir(), 'covers-'));
    mkdirSync(join(dir, 'evidence.parseCv'));
    const bad = { ...golden.get('evidence.parseCv')?.[0], id: 'bad', covers: ['long'] };
    writeFileSync(join(dir, 'evidence.parseCv', 'bad.yaml'), stringify(bad));
    expect(() => loadGolden(dir)).toThrow(/evidence\.parseCv\/bad\.yaml[\s\S]*very-long-input[\s\S]*covers\[0\]/);
  });
});
