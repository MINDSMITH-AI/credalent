import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { intlConfig } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { CLIENT_NAMESPACES } from './clientMessages.ts';

// AIV-P5-006: every translation namespace the candidate site's code reads, here and in the features it imports
// (followed feature to feature), is one the layout hands the browser: a missing one would render its raw key.
const src = join(import.meta.dirname, '..', '..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !name.includes('.test.') ? [path] : [];
  });

describe('the candidate site’s client messages', () => {
  // SAFETY: mutation check: removed 'candidate' from CLIENT_NAMESPACES -> this test failed
  it('include every namespace its code reads, and each is in the catalogue', async () => {
    const tops = new Set(Object.keys((await intlConfig('en', 'Asia/Dubai')).messages));
    const used = new Set<string>();
    const seen = new Set<string>();
    const queue = [import.meta.dirname, join(src, 'app', 'ThemeControl.tsx')];
    while (queue.length) {
      const next = queue.pop() ?? '';
      if (seen.has(next)) continue;
      seen.add(next);
      for (const file of statSync(next).isDirectory() ? files(next) : [next]) {
        const code = readFileSync(file, 'utf8');
        for (const [, feature] of code.matchAll(/@\/features\/([a-z0-9-]+)/g))
          queue.push(join(src, 'features', feature ?? ''));
        for (const [, ns] of code.matchAll(/(?:useTranslations|getTranslations)\([^)]*?'([A-Za-z0-9_]+)/g))
          used.add(ns ?? '');
        for (const [, ns] of code.matchAll(/[`']([A-Za-z0-9_]+)\.[A-Za-z0-9_.]+[`']/g))
          if (tops.has(ns ?? '')) used.add(ns ?? '');
      }
    }
    const missing = [...used].filter((ns) => tops.has(ns) && !(CLIENT_NAMESPACES as readonly string[]).includes(ns));
    expect(missing).toEqual([]);
    expect(CLIENT_NAMESPACES.filter((ns) => !tops.has(ns))).toEqual([]);
  });
});
