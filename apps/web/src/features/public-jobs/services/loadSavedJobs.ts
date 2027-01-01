'use server';

import { SLUG } from '@credalent/jobs';
import { z } from 'zod';
import { candidateSite } from '@/server/flags';
import { toListCards } from '@/server/jobCards';
import { getCatalogue } from '@/server/jobs';
import { publicEntry } from '@/server/publicEntry';
import { getPublicJobs } from '@/server/publicJobs';
import { MAX_SAVED, type JobCardData } from '../domain/jobs-list.ts';

const slugsSchema = z.array(z.string().max(100).regex(SLUG)).max(MAX_SAVED);

/** The cards of the bookmarked listings that are still open, as the list shows them (AIV-P1-802). */
export const loadSavedJobs = publicEntry(
  'the public listings for the slugs a visitor bookmarked: the same cards /jobs shows anyone, and nothing about the visitor',
  async (input: unknown): Promise<JobCardData[]> => {
    candidateSite();
    const slugs = new Set(slugsSchema.parse(input));
    const [jobs, catalogue] = await Promise.all([
      getPublicJobs().listPublicJobs(),
      getCatalogue().getPublishedCatalogue(),
    ]);
    return toListCards(
      jobs.filter((job) => slugs.has(job.slug)),
      catalogue,
    );
  },
);
