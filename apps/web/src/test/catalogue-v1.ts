// For unit tests only: catalogue version 1 from its committed snapshot, as the jobs migration 0012 publishes it (the
// integration suite proves the two equal). The app reads the catalogue from the database (server/jobs.ts). Read as a
// data file, not imported: no code crosses from the jobs module into the app (ADR-002).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CatalogueVersion } from '@credalent/jobs';

const SNAPSHOT = join(import.meta.dirname, '../../../../modules/jobs/src/infrastructure/catalogue-v1.json');

const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as Omit<
  CatalogueVersion,
  'competencies' | 'status' | 'publishedAt' | 'publishedBy' | 'reason'
>;

export const CATALOGUE_V1 = {
  ...snapshot,
  // Version 1 predates platform competencies and job type defaults (AIV-P1-683).
  competencies: [],
  jobTypes: snapshot.jobTypes.map((t) => ({ ...t, defaults: [] })),
  status: 'published',
  publishedAt: new Date('2026-11-20T00:00:00Z'),
  publishedBy: 'system:seed',
  reason: 'Catalogue version 1 from the code catalogue',
} as CatalogueVersion;
