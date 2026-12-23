import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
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

// The worker names a key in other places too, so there it must be the guard's own call.
const guards = (file: string, key: string) =>
  new RegExp(file.startsWith('apps/backend/worker/') ? `gate\\.(?:hold|allows)\\([^)]*'${key}'` : `'${key}'`);

describe('the feature route registry (AIV-P5-070)', () => {
  // SAFETY: mutation check: removed the brand.domain entry from FEATURE_ROUTES -> this test failed naming it
  it('declares exactly the routes the master lists, each under its key', () => {
    expect(declared.toSorted()).toEqual(master.toSorted());
  });

  // SAFETY: mutation check: removed gate.hold from the worker's job intake -> this test failed (evidence.checks)
  it('names files that exist and name the key', () => {
    const missing = Object.entries(FEATURE_ROUTES).flatMap(([key, routes]) =>
      routes
        .flatMap((r) => ('at' in r ? r.at : []))
        .filter(
          (file) => !existsSync(join(repo, file)) || !guards(file, key).test(readFileSync(join(repo, file), 'utf8')),
        )
        .map((file) => `${key}: ${file}`),
    );
    expect(missing).toEqual([]);
  });
});
