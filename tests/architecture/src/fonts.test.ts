import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = join(import.meta.dirname, '..', '..', '..');
// Comment lines may say why; code may not load them.
const BANNED = /^(?!\s*(?:\/\/|\*|\/\*)).*(?:fonts\.(?:googleapis|gstatic)\.com|next\/font\/google|Bricolage|Hanken)/m;

describe('Fonts load only from our own origin (AIV-P1-522)', () => {
  // SAFETY: mutation check: added `import { Inter } from 'next/font/google';` to apps/web/src/app/layout.tsx -> this test failed, naming that file
  it('no source loads a third-party font, Bricolage or Hanken', () => {
    const files = execFileSync('git', ['ls-files', '-z', 'apps/web/src', 'packages', 'modules'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .split('\0')
      .filter((f) => /\.(?:tsx?|css|json)$/.test(f) && !/\.test\.tsx?$|\/generated\//.test(f));
    expect(files.filter((f) => BANNED.test(readFileSync(join(repoRoot, f), 'utf8')))).toEqual([]);
  });
});
