// The public jobs list (AIV-P3-004): search, filter chips and paging over the open jobs, all from the URL.
import type { PublicJob } from '@credalent/jobs';
import { z } from 'zod';

/** The chip each job type counts under; a job type not listed counts under "all" only. */
// shortcut: the chips group catalogue version 1's job types by key; give job types a family in the catalogue when an
// operator adds one that should have a chip (AIV-P2-045).
export const FAMILY_OF: Partial<Record<string, Family>> = {
  software_engineering: 'engineering',
  qa_test_automation: 'engineering',
  ai_llm_engineering: 'engineering',
  forward_deployed_engineering: 'engineering',
  data_ml: 'engineering',
  devops_sre: 'engineering',
  product_management: 'product',
  product_design: 'product',
  sales: 'sales',
  technical_writing_support: 'support',
};
export const FAMILIES = ['engineering', 'product', 'sales', 'support'] as const;
export type Family = (typeof FAMILIES)[number];

/** City options, matched in the job's location ("DIFC, Dubai" is Dubai). */
// shortcut: three launch cities, matched as words in free-text locations; a location field per city comes with search
// facets once more cities list jobs.
export const CITIES = { dubai: 'Dubai', abu_dhabi: 'Abu Dhabi', riyadh: 'Riyadh' } as const;
export type City = keyof typeof CITIES;
const CITY_KEYS = Object.keys(CITIES) as City[];

/** The two separate filters: function (job family) and location. "all" leaves that filter off. */
export type Filters = { family: Family | 'all'; city: City | 'all' };

export const PAGE_SIZE = 20;

/**
 * What a competency's evidence line says to the candidate (AIV-P1-374): its own second-person text, else `fallback`
 * (worded from the name). The recruiter's third-person text never reaches the candidate site to be shown instead.
 */
export const candidateEvidenceText = (
  c: { name: string; candidateEvidence: string | null },
  fallback: (name: string) => string,
) => c.candidateEvidence?.trim() || fallback(c.name);

/** The URL's query, validated (AGENTS.md 3.7): anything unknown falls back to the full first page. */
export const jobsQuery = z.object({
  q: z.string().trim().max(100).catch(''),
  family: z.enum(['all', ...FAMILIES]).catch('all'),
  city: z.enum(['all', ...CITY_KEYS]).catch('all'),
  page: z.coerce.number().int().min(1).catch(1),
});
export type JobsQuery = z.infer<typeof jobsQuery>;

/** Next.js searchParams can repeat a key; the first value counts. */
export const parseJobsQuery = (params: Record<string, string | string[] | undefined>): JobsQuery => {
  const first = (key: string) => [params[key]].flat()[0] ?? '';
  return jobsQuery.parse({
    q: first('q'),
    family: first('family'),
    city: first('city'),
    page: first('page') || 1,
  });
};

const matchesSearch = (job: PublicJob, q: string) => {
  const needle = q.toLocaleLowerCase('en');
  return [job.title, ...job.competencies.map((c) => c.name)].some((text) =>
    text.toLocaleLowerCase('en').includes(needle),
  );
};

const inFamily = (job: PublicJob, family: Filters['family']) => family === 'all' || FAMILY_OF[job.jobType] === family;
const inCity = (job: PublicJob, city: Filters['city']) => city === 'all' || (job.location ?? '').includes(CITIES[city]);

export type Option<V extends string> = { value: V | 'all'; count: number };

export type JobsListView = {
  /** Each group counts over the searched jobs that pass the other group; options with none are left out, unless chosen. */
  families: Option<Family>[];
  cities: Option<City>[];
  jobs: PublicJob[];
  page: number;
  pageCount: number;
};

const options = <V extends string>(values: readonly V[], chosen: V | 'all', count: (value: V | 'all') => number) =>
  (['all', ...values] as const)
    .map((value) => ({ value, count: count(value) }))
    .filter(({ value, count: n }) => value === 'all' || value === chosen || n > 0);

/** Search (title or skill), then both filters, then the page; `jobs` comes newest first and keeps that order. */
export function jobsListView(all: readonly PublicJob[], { q, family, city, page }: JobsQuery): JobsListView {
  const searched = q ? all.filter((job) => matchesSearch(job, q)) : [...all];
  const families = options(
    FAMILIES,
    family,
    (value) => searched.filter((job) => inCity(job, city) && inFamily(job, value)).length,
  );
  const cities = options(
    CITY_KEYS,
    city,
    (value) => searched.filter((job) => inFamily(job, family) && inCity(job, value)).length,
  );
  const filtered = searched.filter((job) => inFamily(job, family) && inCity(job, city));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  return {
    families,
    cities,
    jobs: filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    page: current,
    pageCount,
  };
}

/** Whole days since the job was posted, by the server's clock, so server and browser print the same words. */
export const postedDaysAgo = (postedAt: Date, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - postedAt.getTime()) / 86_400_000));

/** The list URL for a query, leaving defaults out so links stay short and shareable. */
export function jobsHref({ q, family, city, page }: Partial<JobsQuery>): `/jobs` | `/jobs?${string}` {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (family && family !== 'all') params.set('family', family);
  if (city && city !== 'all') params.set('city', city);
  if (page && page > 1) params.set('page', String(page));
  const query = params.toString();
  return query ? `/jobs?${query}` : '/jobs';
}

/** What a job card shows: the public listing's headline facts, with the posted age and pay already worked out. */
export type JobCardData = {
  preview?: Pick<PublicJob, 'description' | 'competencies'>;
  slug: string;
  title: string;
  descriptor: string;
  location: string | null;
  /** The pay band worded ("AED 15,000 to 20,000 a month"); null when the employer did not disclose it. */
  pay: string | null;
  /** The job's top three competency names from its approved rubric; empty when it has none. */
  competencies: string[];
  /** The job type's name from the published catalogue. */
  jobTypeLabel: string;
  postedDays: number;
  /** The last day applications are taken (AIV-P3-017); null for no limit. */
  applicationsCloseOn: string | null;
};
