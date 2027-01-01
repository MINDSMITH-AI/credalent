// The public jobs list (AIV-P3-004): search, filter chips and paging over the open jobs, all from the URL.
import type { CatalogueJobType, PublicJob } from '@credalent/jobs';

/**
 * The chip a catalogue job family counts under (AIV-P1-556). Any other family, or a job type with none, counts under
 * "other", so the chips always add up to "all".
 */
const FAMILY_TAB: Partial<Record<string, Family>> = {
  engineering: 'engineering',
  ai_llm: 'engineering',
  data: 'engineering',
  product: 'product',
  sales: 'sales',
  writing_support: 'support',
};
export const FAMILIES = ['engineering', 'product', 'sales', 'support', 'other'] as const;
export type Family = (typeof FAMILIES)[number];

/** City options, matched in the job's location ("DIFC, Dubai" is Dubai). */
// shortcut: three launch cities, matched as words in free-text locations; a location field per city comes with search
// facets once more cities list jobs.
export const CITIES = { dubai: 'Dubai', abu_dhabi: 'Abu Dhabi', riyadh: 'Riyadh' } as const;
export type City = keyof typeof CITIES;
export const CITY_KEYS = Object.keys(CITIES) as City[];

/** The two separate filters: function (job family) and location. "all" leaves that filter off. */
export type Filters = { family: Family | 'all'; city: City | 'all' };

/** The list URL's query, validated by parseJobsQuery (jobs-query.ts). */
export type JobsQuery = Filters & { q: string; page: number };

export const PAGE_SIZE = 20;

/** The most bookmarks kept and asked for at once; the oldest goes first. */
export const MAX_SAVED = 100;

/**
 * What a competency's evidence line says to the candidate (AIV-P1-374): its own second-person text, else `fallback`
 * (worded from the name), or nothing where the page says the general line once. The recruiter's third-person text never
 * reaches the candidate site to be shown instead.
 */
export const candidateEvidenceText = (
  c: { name: string; candidateEvidence: string | null },
  fallback?: (name: string) => string,
) => c.candidateEvidence?.trim() || fallback?.(c.name);

const matchesSearch = (job: PublicJob, q: string) => {
  const needle = q.toLocaleLowerCase('en');
  return [job.title, ...job.competencies.map((c) => c.name)].some((text) =>
    text.toLocaleLowerCase('en').includes(needle),
  );
};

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
export function jobsListView(
  all: readonly PublicJob[],
  { q, family, city, page }: JobsQuery,
  jobTypes: readonly Pick<CatalogueJobType, 'key' | 'family'>[],
): JobsListView {
  const tabs = new Map(jobTypes.map((type) => [type.key, FAMILY_TAB[type.family ?? '']]));
  const inFamily = (job: PublicJob, chosen: Filters['family']) =>
    chosen === 'all' || (tabs.get(job.jobType) ?? 'other') === chosen;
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
  applicationsCloseOn: Date | null;
};
