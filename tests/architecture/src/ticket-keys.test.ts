import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P1-390 (D-13): a ticket key ("AIV-P1-190") or an issue number ("#740") is for the team, never for a person reading
// the product. It stays out of the copy catalogue and out of the reasons the seed publishes, which the operator console
// shows in its version history.
const repo = join(import.meta.dirname, '..', '..', '..');
const TICKET_REF = /AIV-P\d-\d{3}|(?<![\w&])#\d{2,}\b/;

const strings = (value: unknown, path = ''): [string, string][] =>
  typeof value === 'string'
    ? [[path, value]]
    : value && typeof value === 'object'
      ? Object.entries(value).flatMap(([key, child]) => strings(child, path ? `${path}.${key}` : key))
      : [];

describe('no ticket keys where people read (AIV-P1-390)', () => {
  // SAFETY: mutation check: put "(AIV-P1-190)" in ops.catalogue.description -> this test failed
  it('en.json carries none', () => {
    const catalogue: unknown = JSON.parse(readFileSync(join(repo, 'packages', 'i18n', 'messages', 'en.json'), 'utf8'));
    expect(
      strings(catalogue)
        .filter(([, text]) => TICKET_REF.test(text))
        .map(([key]) => key),
    ).toEqual([]);
  });

  it('the reasons the seed publishes carry none', () => {
    const seeded = [
      ['tools', 'seed', 'src', 'catalogue-v1.ts'],
      ['modules', 'jobs', 'src', 'infrastructure', 'catalogue-v1.fixture.ts'],
      // The migration that rewrote the two reasons already applied (0017, 0029) names the old text on purpose.
    ].map((parts) => readFileSync(join(repo, ...parts), 'utf8'));
    const reasons = seeded.flatMap((source) => [...source.matchAll(/reason: '([^']*)'|, '([^']*)'\)\s*ON CONFLICT/g)]);
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons.filter(([, a, b]) => TICKET_REF.test(a ?? b ?? ''))).toEqual([]);
  });
});
