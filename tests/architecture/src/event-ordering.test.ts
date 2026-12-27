import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { walk } from './rules.ts';

// AIV-P1-425: every event type says, in docs/02-architecture/events.md, why its delivery order does not matter.
const root = resolve(import.meta.dirname, '../../..');

describe('event ordering', () => {
  it('has a row for every event type in modules/*/src', () => {
    // Any quoted `Name.vN`, so a factory such as `requestEvent('X.v1')` is counted like `type: 'X.v1'`.
    const types = new Set(
      [...walk(join(root, 'modules'))]
        .filter((file) => file.includes('/src/') && !file.includes('.test.'))
        .flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/['"]([A-Z]\w+\.v\d+)['"]/g)].map((m) => m[1])),
    );
    const doc = readFileSync(join(root, 'docs/02-architecture/events.md'), 'utf8');
    expect(types.size).toBeGreaterThan(40);
    // SAFETY: mutation check: removed one event's row from events.md -> this test failed
    expect([...types].filter((type) => !new RegExp(`^\\| \`${type}\` +\\|`, 'm').test(doc)).toSorted()).toEqual([]);
  });
});
