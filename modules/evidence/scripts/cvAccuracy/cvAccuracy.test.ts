import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeProvider } from '@credalent/ai';
import { describe, expect, it, vi } from 'vitest';
import { CV_ROLE_LIMIT, CV_SKILL_LIMIT, type CvClaim } from '../../src/domain/cv.ts';
import { readLocally } from '../../src/infrastructure/localLayout.ts';
import { CASES, HOW_MANY } from './cases.ts';
import { measure, pagesOf, SAMPLE, type File } from './cli.ts';
import { outOfOrder, perKind, scoreClaims } from './score.ts';

// AIV-P1-756: the reader measured on synthetic CVs. `sample/` holds one file of each kind, drawn by
// `APP_ENV=local pnpm --filter @credalent/evidence cv:accuracy --sample`; draw it again when cases.ts or render.ts changes.

const sampleOf = (id: string, kind: string): File => {
  const name = `${id}.${kind === 'word' ? 'docx' : 'pdf'}`;
  const found = SAMPLE.find((c) => c.id === id);
  if (!found) throw new Error(`no sample case ${id}`);
  return { case: found, name, data: readFileSync(join(import.meta.dirname, 'sample', name)) };
};
const samples = SAMPLE.map((c) => sampleOf(c.id, c.kind));
async function* filesOf(files: File[]) {
  yield* files;
}

const claim = (excerpt: string, limit: string, dateExcerpt: string | null = null) =>
  ({ excerpt, limit, dateExcerpt }) as CvClaim;

const EMPTY = JSON.stringify({
  contact: { emails: [], phones: [] },
  workHistory: [],
  skills: [],
  statements: [],
  brokenWords: [],
});

describe('Feature: Measure the CV reader (AIV-P1-756)', () => {
  it('has 100 different cases in the kinds it names', () => {
    expect(CASES).toHaveLength(100);
    expect(Object.values(HOW_MANY).reduce((a, b) => a + b)).toBe(100);
    expect(new Set(CASES.map((c) => JSON.stringify({ ...c, id: '' }))).size).toBe(100);
    expect(new Set(CASES.filter((c) => c.arabic).map((c) => c.name)).size).toBe(3);
    for (const c of CASES) expect(new Set(c.roles.map((r) => r.dates)).size, c.id).toBe(c.roles.length);
  });

  // SAFETY: mutation check: inReadingOrder reversed in packages/documents/src/readSure.ts -> this test failed
  it.each(samples)('Scenario: $name is read for free only complete and in order', async (file) => {
    const layout = await readLocally(file.data);
    // Which kinds are free is what a CV costs: a change here is meant, or a fault.
    expect(layout !== null).toBe(['plain', 'linked', 'photo', 'two-page', 'word'].includes(file.case.kind));
    if (layout) expect(outOfOrder(file.case, layout.content)).toEqual([]);
    expect(pagesOf(file.data)).toBe(file.case.kind === 'two-page' ? 2 : 1);
  });

  const run = async (paid: boolean, env = 'local', completion = EMPTY) => {
    const lines: string[] = [];
    const analyze = vi.fn();
    const ports = vi.fn(() => ({
      analyze,
      provider: fakeProvider({
        completion,
      }),
    }));
    const files = filesOf(samples.filter((s) => s.case.kind === 'plain'));
    const code = await measure({ env: { APP_ENV: env }, paid, files, ports, write: (line) => void lines.push(line) });
    return { code, text: lines.join('\n'), ports };
  };

  // SAFETY: mutation check: the `!input.paid` return removed -> this test failed (a paid port was made)
  it('Scenario: without --paid it calls no service and shows the estimated cost', async () => {
    const { code, text, ports } = await run(false);
    expect(code).toBe(0);
    expect(ports).not.toHaveBeenCalled();
    expect(text).toMatch(/Paid run · estimate about USD \d+\.\d\d/);
    expect(text).toContain('Not run.');
  });

  it('Scenario: the report says how many files each number rests on, and holds no CV text', async () => {
    const { text } = await run(true);
    expect(text).toMatch(/plain +1 files · 1 read for free, 0 of them/);
    expect(text).toMatch(/plain +1 files · 0 not read · name 1\/0\/0 · roles 0\/2\/0/);
    expect(text).toMatch(/arabic +not measured/);
    for (const c of samples.filter((s) => s.case.kind === 'plain').map((s) => s.case))
      for (const part of [c.name, ...c.skills, ...c.roles.map((r) => r.title)]) expect(text).not.toContain(part);
  });

  it('a CV the model did not read counts nothing as found', async () => {
    expect((await run(true, 'local', '{}')).text).toMatch(/plain +1 files · 1 not read · name 0\/1\/0 · roles 0\/2\/0/);
  });

  it('runs on a developer machine only', async () => {
    expect((await run(true, 'dev')).code).toBe(2);
  });

  it('counts what was found, missed and wrong, each expected value once', () => {
    const c = { ...(SAMPLE[0] as (typeof SAMPLE)[number]), name: 'Sara Al Qahtani', skills: ['Python', 'SAP'] };
    const [first] = c.roles;
    const skills = ['Python', 'Python', 'Excel'].map((s) => claim(s, CV_SKILL_LIMIT));
    const score = scoreClaims(c, 'Sara  Al Qahtani', [
      claim(first?.title ?? '', CV_ROLE_LIMIT, first?.dates),
      ...skills,
    ]);
    expect(score.name).toEqual({ found: 1, missed: 0, wrong: 0 });
    expect(score.roles).toEqual({ found: 1, missed: c.roles.length - 1, wrong: 0 });
    expect(score.dates).toEqual({ found: 1, missed: c.roles.length - 1, wrong: 0 });
    expect(score.skills).toEqual({ found: 1, missed: 1, wrong: 2 });
  });

  it('counts dates only with their own role, on its line or stored apart', () => {
    const c = SAMPLE[0] as (typeof SAMPLE)[number];
    const [a, b] = c.roles as [(typeof c.roles)[number], (typeof c.roles)[number]];
    const dates = (...roles: CvClaim[]) => scoreClaims({ ...c, roles: [a, b] }, c.name, roles);
    const swapped = dates(claim(a.title, CV_ROLE_LIMIT, b.dates), claim(b.title, CV_ROLE_LIMIT, a.dates));
    expect(swapped.roles).toEqual({ found: 2, missed: 0, wrong: 0 });
    expect(swapped.dates).toEqual({ found: 0, missed: 2, wrong: 2 });
    const inLine = dates(
      claim(`${a.title} | ${a.dates}`, CV_ROLE_LIMIT),
      claim(`${b.title} (${b.dates})`, CV_ROLE_LIMIT),
    );
    expect(inLine.roles).toEqual({ found: 2, missed: 0, wrong: 0 });
    expect(inLine.dates).toEqual({ found: 2, missed: 0, wrong: 0 });
    // The dates stored for the role are what a recruiter sees, whatever its line says.
    const stored = dates(claim(`${a.title} | ${a.dates}`, CV_ROLE_LIMIT, b.dates));
    expect(stored.dates).toEqual({ found: 0, missed: 2, wrong: 1 });
  });

  it('a kind with no file says "not measured"', () => {
    expect(perKind([], () => '')).toEqual(Object.keys(HOW_MANY).map((kind) => `${kind.padEnd(12)} not measured`));
  });
});
