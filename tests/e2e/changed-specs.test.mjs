import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { allSpecs, featureMap, specsFor } from './changed-specs.mjs';

const specs = ['compare.spec.ts', 'ranking-export.spec.ts', 'ranking-bands.spec.ts', 'inbox.spec.ts'];
const map = { ranking: ['ranking-'], compare: ['compare'], files: [] };

test('a changed spec runs, a deleted one does not, and a changed feature runs its specs', () => {
  assert.deepEqual(
    specsFor(
      [
        'tests/e2e/src/inbox.spec.ts',
        'tests/e2e/src/gone.spec.ts',
        'apps/web/src/features/ranking/components/Ranking.tsx',
        'modules/jobs/src/domain/job.ts',
      ],
      specs,
      map,
    ),
    ['src/inbox.spec.ts', 'src/ranking-bands.spec.ts', 'src/ranking-export.spec.ts'],
  );
});

test('every feature folder is in feature-specs.json, and every prefix there still matches a spec', () => {
  const features = readdirSync(new URL('../../apps/web/src/features', import.meta.url));
  assert.deepEqual(Object.keys(featureMap()).toSorted(), features.toSorted());
  for (const [feature, prefixes] of Object.entries(featureMap()))
    for (const prefix of prefixes)
      assert.ok(
        allSpecs().some((spec) => spec.startsWith(prefix)),
        `${feature}: no spec starts with "${prefix}"`,
      );
});
