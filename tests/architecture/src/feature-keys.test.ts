import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURE_KEYS } from '../../../modules/billing/src/domain/entitlements.ts';

/**
 * AIV-P5-042 (ADR-023 point 2): the keys code may ask about are the ones the migrations seed into the feature master, so
 * a typo does not compile and a seeded feature is not forgotten.
 */
const migrations = join(import.meta.dirname, '../../../modules/billing/src/infrastructure/migrations');
const seeded = readdirSync(migrations)
  .filter((file) => file.endsWith('.sql'))
  .flatMap((file) => readFileSync(join(migrations, file), 'utf8').split(';'))
  .filter((statement) => statement.includes('INSERT INTO "billing"."feature"'))
  .flatMap((statement) => [...statement.matchAll(/^\s*\('([a-z0-9.]+)',/gm)].map((match) => match[1]));

describe('the typed feature keys (AIV-P5-042)', () => {
  // SAFETY: mutation check: removed 'api.access' from FEATURE_KEYS -> this test failed
  it('are exactly the keys the migrations seed', () => {
    expect([...FEATURE_KEYS].toSorted()).toEqual(seeded.toSorted());
  });
});
