import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURE_KEYS } from '../../../modules/billing/src/domain/entitlements.ts';
import { FEATURE_ROUTES } from '../../../apps/web/src/featureRoutes.ts';

/**
 * AIV-P5-070: the routes the feature master says a key guards and the routes the app declares are the same, both ways,
 * and a declared guard is where it says.
 */
const repo = join(import.meta.dirname, '../../..');
const migrations = join(repo, 'modules/billing/src/infrastructure/migrations');
const master = readdirSync(migrations)
  .filter((file) => file.endsWith('.sql'))
  .flatMap((file) => readFileSync(join(migrations, file), 'utf8').split(';'))
  .filter((statement) => statement.includes('INSERT INTO "billing"."feature"'))
  .flatMap((statement) => [...statement.matchAll(/^\s*\('([a-z0-9.]+)',.*ARRAY\[(.*?)\]/gm)])
  .flatMap(([, key, routes]) => [...(routes ?? '').matchAll(/'([^']*)'/g)].map(([, route]) => `${key} ${route}`));
const declared = Object.entries(FEATURE_ROUTES).flatMap(([key, routes]) => routes.map((r) => `${key} ${r.route}`));

// A guard call with its key written out: the only way a file counts as guarding a route. A comment or a bare string
// does not.
const CALL = new RegExp(
  `(?:featureLock|featureState|requireFeature|linkedWorkspaceHas|gate\\.(?:hold|allows|workspacesWith))\\([^;]*?'(${FEATURE_KEYS.map((k) => k.replaceAll('.', '\\.')).join('|')})'`,
  'g',
);
const calls = ['apps/web/src', 'apps/backend/worker/src'].flatMap((root) =>
  readdirSync(join(repo, root), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .flatMap((file) =>
      [...readFileSync(join(repo, root, file), 'utf8').matchAll(CALL)].map(([, key]) => `${key}: ${root}/${file}`),
    ),
);
const registry = Object.entries(FEATURE_ROUTES).flatMap(([key, routes]) =>
  routes.flatMap((r) => ('at' in r ? r.at : [])).map((file) => `${key}: ${file}`),
);

describe('the feature route registry (AIV-P5-070)', () => {
  // SAFETY: mutation check: removed the brand.domain entry from FEATURE_ROUTES -> this test failed naming it
  it('declares exactly the routes the master lists, each under its key', () => {
    expect(declared.toSorted()).toEqual(master.toSorted());
  });

  // SAFETY: mutation check: replaced saveBranding's featureLock call with a comment naming the key -> this test failed
  it('every file it names calls the guard with the key', () => {
    expect(registry.filter((entry) => !calls.includes(entry))).toEqual([]);
  });

  // SAFETY: mutation check: added a file calling featureLock that the registry does not list -> this test failed
  it('names every file that calls a guard, so a new gated route cannot go unnoticed', () => {
    expect([...new Set(calls.filter((entry) => !registry.includes(entry)))]).toEqual([]);
  });
});

// The worker's entry point starts Service Bus on import, so its wiring can only be read. What the two calls do is tested
// (apps/backend/worker/src/featureGate.test.ts, tests/integration/src/feature-guards.test.ts).
describe('the worker passes its work through the guard (AIV-P5-043)', () => {
  const main = readFileSync(join(repo, 'apps/backend/worker/src/main.ts'), 'utf8');

  // SAFETY: mutation check: replaced main.ts's holdEvidenceChecks call with another -> this test failed
  it('wraps the evidence mapping handlers and filters the reminder sweep', () => {
    expect(main).toMatch(/holdEvidenceChecks\(\s*gate,\s*createEvidenceMappingHandlers\(/);
    expect(main).toMatch(/workspaceIds: async \(\) => remindable\(gate,/);
  });
});
