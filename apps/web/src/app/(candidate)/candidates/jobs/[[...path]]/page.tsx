import type { Route } from 'next';
import { permanentRedirect } from 'next/navigation';
import { candidateSite } from '@/server/flags';

// The jobs' addresses before AIV-P3-016 (the list, a job and its apply form): a 308 to the same page under /jobs, with
// its query. Here and not in next.config.ts, whose redirects run before the pilot check and would reveal the closed site.
export default async function MovedJobsPage({ params, searchParams }: PageProps<'/candidates/jobs/[[...path]]'>) {
  candidateSite();
  const { path = [] } = await params;
  const query = new URLSearchParams(
    Object.entries(await searchParams).flatMap(([key, value]) => [value ?? ''].flat().map((v) => [key, v])),
  ).toString();
  permanentRedirect(`${['/jobs', ...path].join('/')}${query && `?${query}`}` as Route);
}
