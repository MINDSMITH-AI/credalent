import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P1-335: the app shell frame (top bar, 240 px sidebar, mobile menu) is drawn once, by AppShell. The operator
// console passes its own navigation to it; a second component that draws the frame would drift from the artboards.
const src = join(import.meta.dirname, '..', '..', '..', 'apps', 'web', 'src');

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : e.name.endsWith('.tsx') && !e.name.endsWith('.test.tsx')
        ? [join(dir, e.name)]
        : [],
  );
const files = walk(src);
const text = (file: string) => readFileSync(file, 'utf8');

describe('one app shell frame (AIV-P1-335)', () => {
  // SAFETY: mutation check: added data-page-shell to OpsShellClient.tsx -> this test failed
  it('only AppShell renders the page shell', () => {
    expect(files.filter((f) => text(f).includes('data-page-shell')).map((f) => relative(src, f))).toEqual([
      'features/shell/components/AppShell.tsx',
    ]);
  });

  it('the operator console is composed through AppShell, with no shell of its own', () => {
    expect(files.filter((f) => /\/OpsShell[\w]*\.tsx$/.test(f) && !f.endsWith('OpsShellClient.tsx'))).toEqual([]);
    expect(text(join(src, 'app/(ops)/ops/OpsShellClient.tsx'))).toContain('<AppShell');
  });
});
