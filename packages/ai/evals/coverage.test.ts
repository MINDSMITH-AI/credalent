import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import { loadGolden, scenarios, type Scenario } from './golden.ts';

// AIV-P1-536: the task by scenario grid of the golden set. An empty cell is not applicable, with a reason
// (coverage.yaml); since AIV-P1-537 filled the last one, nothing else explains an empty cell.

const cell = z
  .object({ notApplicable: z.string('not applicable needs a reason').min(1, 'not applicable needs a reason') })
  .strict();
const declarations = z
  .object({
    cases: z.record(z.string(), z.record(z.string(), z.array(z.enum(scenarios)))),
    cells: z.record(z.string(), z.partialRecord(z.enum(scenarios), cell)),
  })
  .strict();
type Declarations = z.infer<typeof declarations>;
type Tagged = Map<string, { id: string; covers?: Scenario[] | undefined }[]>;

const words: Partial<Record<Scenario, string>> = {
  'injection-cv': 'injection in a CV',
  'injection-repository': 'injection in a repository',
  'injection-document': 'injection in a document',
  'injection-reference': 'injection in a reference',
  'very-long-input': 'very long input',
};

function coverage(golden: Tagged, declared: Declarations) {
  const problems: string[] = [];
  for (const task of new Set([...Object.keys(declared.cases), ...Object.keys(declared.cells)]))
    if (!golden.has(task)) problems.push(`coverage.yaml names no such task: ${task}`);
  const grid = [...golden].map(([task, cases]) => {
    for (const id of Object.keys(declared.cases[task] ?? {}))
      if (!cases.some((c) => c.id === id)) problems.push(`coverage.yaml names no such case: ${task}/${id}`);
    const row = scenarios.map((scenario) => {
      const n = cases.filter(
        (c) => c.covers?.includes(scenario) || declared.cases[task]?.[c.id]?.includes(scenario),
      ).length;
      const listed = declared.cells[task]?.[scenario];
      const name = `${task} × ${words[scenario] ?? scenario}`;
      if (n > 0) {
        if (listed) problems.push(`${name}: marked not applicable but a case covers it: remove the mark`);
        return String(n);
      }
      if (!listed) {
        problems.push(`${name}: no case`);
        return 'EMPTY';
      }
      return 'n/a';
    });
    return { task, row };
  });
  return { grid, problems };
}

const golden = loadGolden(import.meta.dirname);
const declared = declarations.parse(parse(readFileSync(join(import.meta.dirname, 'coverage.yaml'), 'utf8')));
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
