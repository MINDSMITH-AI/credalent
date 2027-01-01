import { EXTRACT_LEVELS, EXTRACT_PERIODS, EXTRACT_WORK_MODES } from '@credalent/ai';
import { describe, expect, it, vi } from 'vitest';
import { WORK_PATTERNS } from '../domain/job.ts';
import { SALARY_PERIODS } from '../domain/job-facts.ts';
import { SENIORITY_LEVELS } from '../domain/seniority.ts';
import { detailsExtraction } from './extract-details.ts';

const description = 'Senior AI Engineer\nMeridian Digital is hiring in Dubai. This is an on-site role.';
const cite = (quote: string) => [{ sourceId: 'description', quote, start: 0, end: quote.length, claim: false }];
const missing = { found: false } as const;
const FIELDS = [
  'title',
  'company',
  'location',
  'workMode',
  'team',
  'seniority',
  'salary',
  'bonus',
  'openings',
  'startDate',
  'employmentType',
  'officeDays',
  'languages',
  'visa',
  'interviewRounds',
];
const nothing = { ...Object.fromEntries(FIELDS.map((f) => [f, missing])), other: [] };
const stated = (value: unknown) => ({ found: true, value, citations: cite('x') });
const extract = (answer: object, text = description) =>
  detailsExtraction({
    generateStructured: vi.fn().mockResolvedValue({ ...nothing, ...answer }),
  } as never).extractDetails('w1', text);

describe('read the job details (AIV-P1-670)', () => {
  it('keeps each stated fact with its quote, and leaves an unstated one empty', async () => {
    const result = await extract({
      title: { found: true, value: 'Senior AI Engineer', citations: cite('Senior AI Engineer') },
      company: { found: true, value: 'Meridian Digital', citations: cite('Meridian Digital is hiring in Dubai.') },
      location: missing,
      workMode: { found: true, value: 'on_site', citations: cite('This is an on-site role.') },
    });
    expect(result.title).toEqual({ value: 'Senior AI Engineer', quote: 'Senior AI Engineer' });
    expect(result.company?.value).toBe('Meridian Digital');
    expect(result.workMode?.value).toBe('on_site');
    expect(result.location).toBeNull();
  });

  // AIV-P1-781 (F74, F73).
  it('does not file the company as the team, and keeps a stated team', async () => {
    const company = stated('Meridian Digital');
    expect((await extract({ company, team: stated('meridian  digital') })).team).toBeNull();
    expect((await extract({ company, team: stated('Payments') })).team?.value).toBe('Payments');
  });

  it('leaves out a language only the product answers in', async () => {
    const text = 'Our models answer merchants in Arabic. You need clear written English.';
    expect((await extract({ languages: stated(['Arabic', 'English']) }, text)).facts.languages).toEqual(['English']);
    expect((await extract({ languages: stated(['Arabic']) }, text)).facts).not.toHaveProperty('languages');
  });

  // SAFETY: mutation check: removed the quote test in keepCited -> this test failed
  it('drops a fact that cites nothing', async () => {
    const result = await extract({
      title: { found: true, value: 'Senior AI Engineer', citations: [] },
      company: missing,
      location: missing,
      workMode: missing,
    });
    expect(result.title).toBeNull();
  });

  it('drops an empty value and a work mode the job does not know', async () => {
    const result = await extract({
      title: missing,
      company: { found: true, value: '  ', citations: cite('x') },
      location: missing,
      workMode: { found: true, value: 'anywhere', citations: cite('x') },
    });
    expect(result.company).toBeNull();
    expect(result.workMode).toBeNull();
  });

  it('asks the model for the same work modes, levels and periods the job stores', () => {
    expect([...EXTRACT_WORK_MODES]).toEqual([...WORK_PATTERNS]);
    expect([...EXTRACT_LEVELS]).toEqual(Object.values(SENIORITY_LEVELS).flat());
    expect([...EXTRACT_PERIODS]).toEqual([...SALARY_PERIODS]);
  });

  it('keeps every other stated fact, pay in minor units (AIV-P1-687)', async () => {
    const result = await extract({
      team: stated('Data Platform'),
      seniority: { found: true, value: 'senior', citations: cite('Senior AI Engineer') },
      salary: stated({ min: 32_000, max: 38_000, currency: 'SAR', period: 'month' }),
      bonus: stated('Annual bonus'),
      openings: stated(1),
      startDate: stated('Within 60 days'),
      employmentType: { found: true, value: 'Full time, permanent', citations: cite('Full-time, permanent role') },
      officeDays: stated(3),
      languages: stated(['English']),
      visa: stated('Transferable Iqama preferred'),
      interviewRounds: stated(['Recruiter screen', 'Live technical task']),
      other: [{ label: 'On call', value: 'One week in six', citations: cite('x') }],
    });
    expect(result.team?.value).toBe('Data Platform');
    expect(result.seniority?.value).toEqual({ track: 'individual', level: 'senior' });
    expect(result.facts).toEqual({
      salary: { minMinor: 3_200_000, maxMinor: 3_800_000, currency: 'SAR', period: 'month' },
      bonus: 'Annual bonus',
      openings: 1,
      startDate: 'Within 60 days',
      employmentType: 'Full time, permanent',
      officeDaysPerWeek: 3,
      languages: ['English'],
      visa: 'Transferable Iqama preferred',
      interviewRounds: ['Recruiter screen', 'Live technical task'],
      other: [{ label: 'On call', value: 'One week in six' }],
    });
  });

  it('drops a value out of range and keeps the rest; KWD has three decimals', async () => {
    const result = await extract({
      salary: stated({ min: 2000, max: 1000, currency: 'KWD', period: 'month' }),
      openings: stated(1),
    });
    expect(result.facts).toEqual({ openings: 1 });
    expect(result.salaryUnreadable).toBe(true);
    const kwd = await extract({ salary: stated({ min: 1, max: 2, currency: 'KWD', period: null }) });
    expect(kwd.facts.salary).not.toHaveProperty('period');
    expect(kwd.facts.salary).toMatchObject({ minMinor: 1000, maxMinor: 2000, currency: 'KWD' });
    for (const currency of ['', 'kwd', 'ZZZ', 'riyal']) {
      const bad = await extract({ salary: stated({ min: 1, max: 2, currency, period: 'month' }) });
      expect(bad.facts).not.toHaveProperty('salary');
      expect(bad.salaryUnreadable).toBe(true);
    }
  });
});

// QA 1 Jan 2027, R13: "Full time, permanent" and "Senior" were filled in; the description states neither word.
describe('a fact holds only what its quote states', () => {
  const text = 'Hybrid, full time.\nMust have: 5 years as a product owner or product manager.';
  it('leaves "permanent" out of the employment type', async () => {
    const employmentType = { found: true, value: 'Full time, permanent', citations: cite('Hybrid, full time.') };
    expect((await extract({ employmentType }, text)).facts.employmentType ?? '').not.toMatch(/permanent/i);
  });
  it.each([
    ['Full time permanent', 'Hybrid, full time.', 'Full time'],
    ['12-month contract', 'Contract: 12 months', '12-month contract'],
    ['Full-time', 'Full time', 'Full-time'],
  ])('%s quoted from "%s" is %s', async (value, quote, kept) => {
    const employmentType = { found: true, value, citations: cite(quote) };
    expect((await extract({ employmentType }, quote)).facts.employmentType).toBe(kept);
  });
  it('reads no seniority from a number of years', async () => {
    const seniority = { found: true, value: 'senior', citations: cite('5 years as a product owner') };
    expect((await extract({ seniority }, text)).seniority).toBeNull();
  });
});
