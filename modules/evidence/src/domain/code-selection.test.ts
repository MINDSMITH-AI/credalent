import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  askedSkills,
  BYTES_PER_REPOSITORY,
  FILES_PER_REPOSITORY,
  ownFiles,
  selectCode,
  type CodeSelection,
} from './code-selection.ts';
import { codeCredits } from './skill-signals/classify.ts';

// AIV-P1-193: the deterministic, seeded choice of the candidate's own files. Synthetic paths only.

const HEAD = 'a1b2c3d';
const SPECS = Array.from({ length: 9 }, (_, i) => `tests/e2e/flow-${i + 1}.spec.ts`);
const TEAMMATE_CONFIG = 'playwright.config.ts';
const TEST_AUTOMATION = { id: 'c-tad', name: 'Test automation design', evidenceExpected: '' };

/** Hessa's commits: one each on her specs, and `extra` for any other file (her own unless `others` says how many). */
function select(
  listing: { path: string; size?: number }[],
  extra: { path: string; mine: number; others: number }[] = [],
  head = HEAD,
): CodeSelection {
  const commits = [
    ...listing
      .filter((e) => e.path !== TEAMMATE_CONFIG && !extra.some((x) => x.path === e.path))
      .map((e) => ({ mine: true, paths: [e.path] })),
    { mine: false, paths: [TEAMMATE_CONFIG] },
    ...extra.flatMap(({ path, mine, others }) => [
      ...Array.from({ length: mine }, () => ({ mine: true, paths: [path] })),
      ...Array.from({ length: others }, () => ({ mine: false, paths: [path] })),
    ]),
  ];
  const paths = listing.map((e) => e.path);
  return selectCode(head, listing, codeCredits(paths, []), ownFiles(commits), askedSkills([TEST_AUTOMATION]));
}

const checkout = [TEAMMATE_CONFIG, 'README.md', ...SPECS].map((path) => ({ path, size: 2_000 }));

/** A fixed pseudo-random shuffle, so a failure repeats. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1_103_515_245 + 12_345) % 2 ** 31;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

const firstBySeed = (head: string, paths: readonly string[], n: number) =>
  paths
    .map((p) => ({ p, key: createHash('sha256').update(`${head}:${p}`).digest('hex') }))
    .toSorted((a, b) => (a.key < b.key ? -1 : 1))
    .slice(0, n)
    .map((x) => x.p);

describe('Feature: Deterministic choice of the candidate files to read (AIV-P1-193)', () => {
  // SAFETY: mutation check: the seeded sort replaced with the listing order -> this test failed
  it('Scenario: The same repository yields the same files, whatever order the listing comes in', () => {
    const first = select(checkout);
    expect(first).toEqual({
      commitSha: HEAD,
      competencies: [{ competencyId: 'c-tad', read: firstBySeed(HEAD, SPECS, 4), skipped: 5 }],
    });
    for (let seed = 1; seed <= 25; seed++) expect(select(shuffled(checkout, seed))).toEqual(first);
  });

  it('Scenario: A new commit can change the choice, and says so', () => {
    const later = select(checkout, [], 'e4f5a6b');
    expect(later.commitSha).toBe('e4f5a6b');
    expect(later.competencies[0]).toEqual({
      competencyId: 'c-tad',
      read: firstBySeed('e4f5a6b', SPECS, 4),
      skipped: 5,
    });
  });

  describe("Scenario Outline: Files that are not the candidate's own work are never chosen", () => {
    // Every case makes the file one of only two eligible, so it would be read if it counted.
    const two = [TEAMMATE_CONFIG, SPECS[0] as string].map((path) => ({ path, size: 2_000 }));
    // SAFETY: mutation check: the authorship filter removed from selectCode -> the "another author" case failed
    // SAFETY: mutation check: the code-level filter removed from codeCredits -> the examples/ and fixtures/ cases failed
    it.each([
      ['tests/legacy/cart.spec.ts', 'has 3 of its 5 commits by another author', 2_000, { mine: 2, others: 3 }],
      ['tests/legacy/tie.spec.ts', 'has as many commits by another author as by her', 2_000, { mine: 2, others: 2 }],
      ['examples/demo.spec.ts', 'is under examples/', 2_000, { mine: 1, others: 0 }],
      ['fixtures/cart.spec.ts', 'is under fixtures/', 2_000, { mine: 1, others: 0 }],
      ['node_modules/x/test/a.spec.js', 'is an ignored path', 2_000, { mine: 1, others: 0 }],
      ['tests/huge-fixture.spec.ts', 'is 90 KB, over the 64 KB file cap', 90 * 1024, { mine: 1, others: 0 }],
    ])('"%s" %s', (path, _reason, size, by) => {
      const chosen = select([...two, { path, size }], [{ path, ...by }]);
      expect(chosen.competencies[0]?.read).toEqual([SPECS[0]]);
    });

    it('an oversized file of her own is counted as skipped, not read in part', () => {
      const chosen = select([...two, { path: 'tests/huge.spec.ts', size: 90 * 1024 }]);
      expect(chosen.competencies[0]).toMatchObject({ read: [SPECS[0]], skipped: 1 });
    });
  });

  it('Scenario: Caps hold for a large repository', () => {
    const competencies = [
      TEST_AUTOMATION,
      { id: 'c-perf', name: 'Performance testing', evidenceExpected: '' },
      { id: 'c-data', name: 'Data engineering', evidenceExpected: '' },
    ];
    const files = [
      TEAMMATE_CONFIG,
      ...Array.from({ length: 20 }, (_, i) => `tests/e2e/flow-${i}.spec.ts`),
      ...Array.from({ length: 20 }, (_, i) => `load/k6/scenario-${i}.js`),
      ...Array.from({ length: 20 }, (_, i) => `warehouse/model_${i}.sql`),
    ];
    const listing = files.map((path) => ({ path, size: 30 * 1024 }));
    const own = ownFiles(files.filter((p) => p !== TEAMMATE_CONFIG).map((p) => ({ mine: true, paths: [p] })));
    const chosen = selectCode(HEAD, listing, codeCredits(files, []), own, askedSkills(competencies));
    const read = new Set(chosen.competencies.flatMap((c) => c.read));
    expect(read.size).toBeLessThanOrEqual(FILES_PER_REPOSITORY);
    expect(read.size * 30 * 1024).toBeLessThanOrEqual(BYTES_PER_REPOSITORY);
    // 30 KB files: the 256 KB budget stops at 8 files, so the third competency gets none and says so.
    expect(chosen.competencies.map((c) => [c.read.length, c.read.length + c.skipped])).toEqual([
      [4, 20],
      [4, 20],
      [0, 20],
    ]);
    const small = selectCode(
      HEAD,
      files.map((path) => ({ path, size: 10 * 1024 })),
      codeCredits(files, []),
      own,
      askedSkills(competencies),
    );
    expect(small.competencies.map((c) => [c.read.length, c.read.length + c.skipped])).toEqual([
      [4, 20],
      [4, 20],
      [4, 20],
    ]);
    expect(new Set(small.competencies.flatMap((c) => c.read)).size).toBe(FILES_PER_REPOSITORY);
  });

  it('Scenario: Nothing eligible is a gap, not a low level', () => {
    const tarek = ['README.md', 'src/app.ts', 'src/cart.ts'].map((path) => ({ path, size: 2_000 }));
    expect(select(tarek).competencies).toEqual([{ competencyId: 'c-tad', read: [], skipped: 0 }]);
  });

  it('with two runners configured, a spec is credited to neither, as the grade does', () => {
    const both = [...checkout, { path: 'vitest.config.ts', size: 100 }];
    expect(select(both).competencies[0]).toMatchObject({ read: [], skipped: 0 });
  });

  it('a file read for an earlier competency counts again for a later one, at no cost', () => {
    const listing = [TEAMMATE_CONFIG, 'tests/api/orders.spec.ts'].map((path) => ({ path, size: 2_000 }));
    const own = new Set(['tests/api/orders.spec.ts']);
    const twice = askedSkills([TEST_AUTOMATION, { id: 'c-api', name: 'API testing', evidenceExpected: '' }]);
    const chosen = selectCode(
      HEAD,
      listing,
      codeCredits(
        listing.map((e) => e.path),
        [],
      ),
      own,
      twice,
    );
    expect(chosen.competencies.map((c) => c.read)).toEqual([
      ['tests/api/orders.spec.ts'],
      ['tests/api/orders.spec.ts'],
    ]);
  });
});

describe('ownFiles: a majority of the commits that touched the file, ties excluded', () => {
  it('counts each commit once per file', () => {
    expect(
      ownFiles([
        { mine: true, paths: ['a.ts', 'a.ts', 'b.ts'] },
        { mine: false, paths: ['a.ts'] },
        { mine: false, paths: ['b.ts'] },
        { mine: true, paths: ['c.ts'] },
      ]),
    ).toEqual(new Set(['c.ts']));
  });
});
