// The spec files a pull request must run on top of the smoke list (pr.yml "changes", AIV-P1-729): the specs it changed,
// and the specs of each front-end feature it changed (feature-specs.json: feature folder -> spec name prefixes).
// Usage: git diff --name-only … | node changed-specs.mjs; prints the files, space separated, relative to tests/e2e.
// shortcut: a change under modules/, packages/ or app/ maps to no spec; the full run (twice a week, the "full-e2e"
// label, before a promotion) covers it. Upgrade when a break slips through a smoke run.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (path) => new URL(path, import.meta.url);

/** `changed`: repository paths; `specs`: the spec file names that exist; `map`: feature-specs.json. */
export function specsFor(changed, specs, map) {
  const picked = new Set();
  for (const path of changed) {
    const own = /^tests\/e2e\/src\/([^/]+\.spec\.ts)$/.exec(path)?.[1];
    if (own && specs.includes(own)) picked.add(own);
    const feature = /^apps\/web\/src\/features\/([^/]+)\//.exec(path)?.[1];
    for (const prefix of map[feature] ?? []) for (const spec of specs) if (spec.startsWith(prefix)) picked.add(spec);
  }
  return [...picked].toSorted().map((spec) => `src/${spec}`);
}

export const allSpecs = () => readdirSync(here('src')).filter((file) => file.endsWith('.spec.ts'));
export const featureMap = () => JSON.parse(readFileSync(here('feature-specs.json'), 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const changed = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  process.stdout.write(specsFor(changed, allSpecs(), featureMap()).join(' '));
}
