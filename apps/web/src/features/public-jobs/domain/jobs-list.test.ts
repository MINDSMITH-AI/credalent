import type { PublicJob } from '@credalent/jobs';
import { describe, expect, it } from 'vitest';
import { jobsHref, jobsListView, postedDaysAgo, PAGE_SIZE } from './jobs-list.ts';
import { parseJobsQuery } from './jobs-query.ts';

const day = (n: number) => new Date(Date.UTC(2026, 10, 19 - n, 9));
const job = (title: string, jobType: string, location: string, postedDaysBack: number, skills: string[] = []) =>
  ({
    slug: title.toLowerCase().replaceAll(/[^a-z]+/g, '-'),
    title,
    jobType,
    descriptor: 'A synthetic employer',
    location,
    payBand: null,
    description: null,
    contract: null,
    workPattern: null,
    competencies: skills.map((name) => ({ name, candidateEvidence: 'Work you did', levelNeeded: 4 })),
    postedAt: day(postedDaysBack),
    applicationsOpenOn: null,
    applicationsCloseOn: null,
  }) satisfies PublicJob;

// The ticket's five synthetic jobs, newest first as the read model returns them.
const FIVE = [
  job('Real Estate Sales Consultant', 'sales', 'Dubai', 2, ['Closing sales']),
  job('Senior AI Engineer', 'ai_llm_engineering', 'DIFC, Dubai', 6, ['LLM systems in production']),
  job('QA Automation Engineer', 'qa_test_automation', 'Dubai, hybrid', 9, ['Test automation design']),
  job('Senior Product Manager, Payments', 'product_management', 'Dubai Internet City', 9, ['Discovery to decision']),
  job('Senior Software Engineer, Banking', 'software_engineering', 'Dubai', 12, ['System design in production']),
];
const all = { q: '', family: 'all', city: 'all', page: 1 } as const;
// Each job type's family, as the published catalogue gives it.
const TYPES = [
  ['software_engineering', 'engineering'],
  ['ai_llm_engineering', 'ai_llm'],
  ['qa_test_automation', 'engineering'],
  ['ml_engineering_mlops', 'data'],
  ['product_management', 'product'],
  ['sales', 'sales'],
  ['devops_sre', 'engineering'],
  ['technical_writing_support', 'writing_support'],
  ['growth_marketing', 'marketing'],
  ['unplaced_type', null],
].map(([key, family]) => ({ key: key as string, family: family ?? null }));
const view = (jobs: Parameters<typeof jobsListView>[0], query: Parameters<typeof jobsListView>[1]) =>
  jobsListView(jobs, query, TYPES);

describe('Scenario: The list shows every published job with counts', () => {
  it('function reads All 5, Engineering 3, Product 1, Sales 1; location reads All 5, Dubai 5; empty ones are left out', () => {
    const result = view(FIVE, all);
    expect(result.families).toEqual([
      { value: 'all', count: 5 },
      { value: 'engineering', count: 3 },
      { value: 'product', count: 1 },
      { value: 'sales', count: 1 },
    ]);
    expect(result.cities).toEqual([
      { value: 'all', count: 5 },
      { value: 'dubai', count: 5 },
    ]);
  });
});

describe('Scenario Outline: Filtering by chip', () => {
  it.each([
    ['engineering', 3],
    ['product', 1],
    ['sales', 1],
    ['dubai', 5],
  ] as const)('%s shows %i jobs, newest first', (value, count) => {
    const { jobs } = view(FIVE, value === 'dubai' ? { ...all, city: value } : { ...all, family: value });
    expect(jobs).toHaveLength(count);
    expect(jobs.map((j) => j.postedAt.getTime())).toEqual(
      jobs.map((j) => j.postedAt.getTime()).toSorted((a, b) => b - a),
    );
  });

  it('the URL keeps the search and filter, and leaves defaults out', () => {
    expect(jobsHref({ q: 'AI', family: 'engineering', city: 'dubai', page: 2 })).toBe(
      '/jobs?q=AI&family=engineering&city=dubai&page=2',
    );
    expect(jobsHref({ q: '', family: 'all', city: 'all', page: 1 })).toBe('/jobs');
  });
});

describe('Scenario Outline: Filters are separate and counts reflect the other filter', () => {
  const mixed = [
    ...FIVE.slice(0, 3),
    job('Riyadh Support Lead', 'technical_writing_support', 'Riyadh', 3),
    job('Riyadh Platform Engineer', 'devops_sre', 'Riyadh', 4),
  ];

  it.each([
    ['engineering', 'dubai', 2],
    ['all', 'riyadh', 2],
    ['engineering', 'riyadh', 1],
  ] as const)('function %s and location %s show %i jobs', (family, city, count) => {
    expect(view(mixed, { ...all, family, city }).jobs).toHaveLength(count);
  });

  it('each group counts over the other filter', () => {
    expect(view(mixed, { ...all, city: 'riyadh' }).families).toEqual([
      { value: 'all', count: 2 },
      { value: 'engineering', count: 1 },
      { value: 'support', count: 1 },
    ]);
    expect(view(mixed, { ...all, family: 'engineering' }).cities).toEqual([
      { value: 'all', count: 3 },
      { value: 'dubai', count: 2 },
      { value: 'riyadh', count: 1 },
    ]);
  });
});

describe('Scenario: Searching by title or skill', () => {
  it('"QA" finds only QA Automation Engineer; a skill ("closing") finds its job; case does not matter', () => {
    expect(view(FIVE, { ...all, q: 'QA' }).jobs.map((j) => j.title)).toEqual(['QA Automation Engineer']);
    expect(view(FIVE, { ...all, q: 'closing' }).jobs.map((j) => j.title)).toEqual(['Real Estate Sales Consultant']);
  });

  it('the chosen option stays, with 0, when a search leaves it empty', () => {
    expect(view(FIVE, { ...all, q: 'QA', family: 'sales' }).families).toContainEqual({
      value: 'sales',
      count: 0,
    });
  });

  it('option counts follow the search', () => {
    const result = view(FIVE, { ...all, q: 'senior' });
    expect(result.families).toEqual([
      { value: 'all', count: 3 },
      { value: 'engineering', count: 2 },
      { value: 'product', count: 1 },
    ]);
    expect(result.cities).toEqual([
      { value: 'all', count: 3 },
      { value: 'dubai', count: 3 },
    ]);
  });
});

describe('Scenario: No results', () => {
  it('"Pastry chef" finds nothing', () => {
    expect(view(FIVE, { ...all, q: 'Pastry chef' }).jobs).toEqual([]);
  });
});

describe('Scenario: Unpublished jobs never appear', () => {
  it('with Senior AI Engineer gone from the read model, All reads 4', () => {
    const open = FIVE.filter((j) => j.title !== 'Senior AI Engineer');
    expect(view(open, all).families[0]).toEqual({ value: 'all', count: 4 });
  });
});

describe('paging and the query string', () => {
  const many = Array.from({ length: PAGE_SIZE + 3 }, (_, i) => job(`Job ${i}`, 'sales', 'Riyadh', i));

  it('shows 20 a page; a page past the end shows the last page', () => {
    expect(view(many, all)).toMatchObject({ page: 1, pageCount: 2 });
    expect(view(many, { ...all, page: 2 }).jobs).toHaveLength(3);
    expect(view(many, { ...all, page: 9 })).toMatchObject({ page: 2 });
  });

  it('parses the URL, and falls back on anything unknown', () => {
    expect(parseJobsQuery({ q: ' AI ', family: 'engineering', city: 'riyadh', page: '2' })).toEqual({
      q: 'AI',
      family: 'engineering',
      city: 'riyadh',
      page: 2,
    });
    expect(parseJobsQuery({ q: ['a', 'b'], family: 'weights', city: 'mars', page: '-1' })).toEqual({
      q: 'a',
      family: 'all',
      city: 'all',
      page: 1,
    });
    expect(parseJobsQuery({ q: 'x'.repeat(101) })).toEqual(all);
  });

  it('posted age is whole days by the server clock, never negative', () => {
    expect(postedDaysAgo(day(2), day(0))).toBe(2);
    expect(postedDaysAgo(day(0), day(2))).toBe(0);
  });
});

describe('Scenario: The function tabs add up to All (AIV-P1-802)', () => {
  it('machine learning counts under Engineering; a family no tab names, none, or an unknown type counts under Other', () => {
    const open = [
      job('Software Engineer', 'software_engineering', 'Dubai', 1),
      job('ML Engineer', 'ml_engineering_mlops', 'Dubai', 2),
      job('Growth Marketer', 'growth_marketing', 'Dubai', 3),
      job('Unplaced Job', 'unplaced_type', 'Dubai', 4),
      job('Newer Job', 'not_in_the_list', 'Dubai', 5),
    ];
    expect(view(open, all).families).toEqual([
      { value: 'all', count: 5 },
      { value: 'engineering', count: 2 },
      { value: 'other', count: 3 },
    ]);
    expect(view(open, { ...all, family: 'other' }).jobs.map((j) => j.title)).toEqual([
      'Growth Marketer',
      'Unplaced Job',
      'Newer Job',
    ]);
  });
});
