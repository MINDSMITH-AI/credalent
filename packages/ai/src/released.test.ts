import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { templateVersionOf } from './client.ts';
import { RELEASED_TEMPLATE_VERSIONS } from './released.ts';

it('lists every prompt version a prompt file can send (AIV-P5-073)', () => {
  const dir = new URL('./prompts/', import.meta.url);
  const written = readdirSync(dir)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'interviews.liveTaskAssist.ts')
    .flatMap((name) => [...readFileSync(new URL(name, dir), 'utf8').matchAll(/'([a-z]+\.[A-Za-z]+@\d+)'/g)])
    .map((match) => templateVersionOf(match[1] ?? ''));
  expect([...RELEASED_TEMPLATE_VERSIONS].toSorted()).toEqual([...new Set(written)].toSorted());
});
