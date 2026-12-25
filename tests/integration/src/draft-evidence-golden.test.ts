import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { loadGolden } from '@credalent/ai/evals';
import { LEADERSHIP_JOB_TYPES } from '@credalent/seed/job-types';
import { describe, expect, it } from 'vitest';

// AIV-P1-523: each jobs.draftCompetencies golden case states its job type's "Evidence that counts", and it is the
// catalogue's text (catalogue-v1, the leadership seed or the fallback's migration 0051), so a case cannot drift from what the product sends.
// No database: reads files only. Synthetic catalogue text only.

const catalogue = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../../modules/jobs/src/infrastructure/catalogue-v1.json'), 'utf8'),
) as { jobTypes: { key: string; evidence: { en: string } }[] };
// The fallback job type (AIV-P1-691) is in neither: its text is the one migration 0051 publishes.
const [, fallbackEvidence = ''] =
  /'\{"en": "(Work samples[^"]*)"\}'/.exec(
    readFileSync(
      join(import.meta.dirname, '../../../modules/jobs/src/infrastructure/migrations/0051_catalogue_other_role.sql'),
      'utf8',
    ),
  ) ?? [];
const evidenceOf = new Map<string, string>([
  ...catalogue.jobTypes.map((t) => [t.key, t.evidence.en] as const),
  ...LEADERSHIP_JOB_TYPES.map((t) => [t.key, t.evidence] as const),
  ['other_role', fallbackEvidence],
]);
const evalsDir = dirname(createRequire(import.meta.url).resolve('@credalent/ai/evals'));
const cases = loadGolden(evalsDir).get('jobs.draftCompetencies') ?? [];

describe('Scenario: A drifted evidence text in a golden case fails the unit test', () => {
  // SAFETY: mutation check: changed the product-owner case's evidence text -> "product-owner (product_owner)" failed
  it.each(cases.map((c) => [`${c.id} (${String(c.input['jobType'])})`, c] as const))(
    '%s states the catalogue text',
    (_, c) => {
      expect(c.input['evidence']).toBe(evidenceOf.get(String(c.input['jobType'])));
    },
  );
});
