import { z } from 'zod';
import { CITY_KEYS, FAMILIES, type JobsQuery } from './jobs-list.ts';

// Apart from jobs-list.ts, which browser code imports: zod there was shipped to and run on every public page (AIV-P5-006).

/** The URL's query, validated (AGENTS.md 3.7): anything unknown falls back to the full first page. */
const jobsQuery = z.object({
  q: z.string().trim().max(100).catch(''),
  family: z.enum(['all', ...FAMILIES]).catch('all'),
  city: z.enum(['all', ...CITY_KEYS]).catch('all'),
  page: z.coerce.number().int().min(1).catch(1),
});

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
