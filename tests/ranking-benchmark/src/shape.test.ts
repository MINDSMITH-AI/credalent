import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { files, JOBS_DIR, jobOf, list, read, renderSheet } from './set.ts';

const JOBS = [
  'qa-automation-engineer',
  'real-estate-sales-consultant',
  'senior-product-designer',
  'senior-product-manager-payments',
  'staff-backend-engineer',
];
const personas = read(resolve(import.meta.dirname, '../../../docs/00-product/personas.md'));

describe.each(JOBS)('%s', (slug) => {
  const dir = join(JOBS_DIR, slug);
  const candidates = list(dir, 'candidates');

  it('has 8 to 10 candidates, each with a CV PDF, documents, a transcript and a repository where needed', () => {
    expect(candidates.length).toBeGreaterThanOrEqual(8);
    expect(candidates.length).toBeLessThanOrEqual(10);
    for (const candidate of candidates) {
      const at = join(dir, 'candidates', candidate);
      expect(read(at, 'cv.pdf').startsWith('%PDF'), candidate).toBe(true);
      expect(list(at, 'documents').length, candidate).toBeGreaterThan(0);
      expect(read(at, 'transcript.md'), candidate).toContain('Interviewer:');
      expect(existsSync(join(at, 'repo')), candidate).toBe(jobOf(dir).repository);
    }
  });

  it('has a rubric weighted to 100 and a ranking sheet built from the current files', () => {
    expect(jobOf(dir).competencies.reduce((sum, c) => sum + c.weight, 0)).toBe(100);
    expect(read(dir, 'sheet.md')).toBe(renderSheet(dir));
  });

  it('names only people in personas.md', () => {
    for (const candidate of candidates) {
      const name = /^# (.+)$/m.exec(read(dir, 'candidates', candidate, 'cv.md'))?.[1] ?? '';
      expect(personas, candidate).toContain(name || candidate);
      expect(personas.toLowerCase().replaceAll(' ', '-'), candidate).toContain(candidate);
    }
  });

  // ranking.yaml is the recruiter's, added later; whenever it is there it must be complete.
  it.skipIf(!existsSync(join(dir, 'ranking.yaml')))('has a complete ranking', () => {
    const { reviewer, date, top3, ranking } = parse(read(dir, 'ranking.yaml'));
    expect(reviewer).toBeTruthy();
    expect(date).toBeTruthy();
    const order: string[] = ranking.map((r: { candidate: string }) => r.candidate);
    expect(order.toSorted()).toEqual(candidates);
    expect(top3).toEqual(order.slice(0, 3));
    for (const row of ranking) expect(row.reason, row.candidate).toBeTruthy();
  });
});

const arabicShare = (text: string) => {
  const arabic = text.match(/\p{Script=Arabic}/gu)?.length ?? 0;
  return arabic / (arabic + (text.match(/\p{Script=Latin}/gu)?.length ?? 0));
};

it('has an Arabic CV, a mixed Arabic and English CV and a two-column PDF CV', () => {
  const cvs = files(JOBS_DIR)
    .filter((f) => f.endsWith('/cv.md'))
    .map((f) => read(JOBS_DIR, f));
  // An Arabic CV keeps its email and phone in Latin letters, so it is never all Arabic.
  expect(cvs.some((cv) => arabicShare(cv) > 0.8)).toBe(true);
  expect(cvs.some((cv) => arabicShare(cv) > 0.1 && arabicShare(cv) < 0.8)).toBe(true);
  expect(cvs.some((cv) => cv.startsWith('<!-- columns -->'))).toBe(true);
});

it('holds only synthetic emails, hosts and phone numbers', () => {
  // SAFETY: mutation check: an @gmail.com address added to one cv.md -> this test failed
  const text = files(JOBS_DIR)
    .filter((f) => !f.endsWith('.pdf'))
    .map((f) => read(JOBS_DIR, f))
    .join('\n');
  for (const [, domain] of text.matchAll(/[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g)) expect(domain).toBe('example.com');
  for (const [, host] of text.matchAll(/https?:\/\/([^/\s)`'"]+)/g)) expect(host).toMatch(/\.credalent\.example$/);
  for (const [phone] of text.matchAll(/\+\d[\d ]{8,}\d/g)) expect(phone).toMatch(/^\+44 7700 900\d{3}$/);
});
