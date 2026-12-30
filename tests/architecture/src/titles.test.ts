import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P1-336: every route carries a browser title from a template, and a detail page names its own entity.
const app = join(import.meta.dirname, '..', '..', '..', 'apps', 'web', 'src', 'app');

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === 'api' ? [] : walk(join(dir, e.name))) : [join(dir, e.name)],
  );

const files = walk(app);
const pages = files.filter((f) => f.endsWith('/page.tsx'));
const hasTitle = (f: string) =>
  /export (?:async function generateMetadata|const (?:generateMetadata|metadata)|\{ generateMetadata \} from)\b/.test(
    readFileSync(f, 'utf8'),
  );
const rel = (f: string) => relative(app, f);

/** Redirect-only pages, and token links whose title must not name the record (AIV-P1-336, AGENTS.md 1.2). */
const NO_ENTITY = [
  '(candidate)/candidates/jobs/[[...path]]/page.tsx',
  '(recruiter)/app/jobs/(job)/[jobId]/page.tsx',
  '(client)/share/[token]/page.tsx',
  '(portal)/r/[token]/page.tsx',
];

/** The page's own title, else the nearest layout above it (route groups included). */
function titled(page: string): boolean {
  if (hasTitle(page)) return true;
  for (let dir = dirname(page); dir.startsWith(app); dir = dirname(dir)) {
    const layout = join(dir, 'layout.tsx');
    if (existsSync(layout) && hasTitle(layout)) return true;
  }
  return false;
}

describe('browser titles (AIV-P1-336)', () => {
  it('every page has a title of its own or from a layout', () => {
    expect(pages.filter((p) => !titled(p)).map(rel)).toEqual([]);
  });

  // SAFETY: mutation check: removed generateMetadata from ops/workspaces/[id]/(company)/(overview)/page.tsx -> this test failed
  it('every detail page (a dynamic segment) names its own entity', () => {
    expect(
      pages.filter((p) => /\[[^\].][^\]]*\]/.test(rel(p)) && !hasTitle(p) && !NO_ENTITY.includes(rel(p))).map(rel),
    ).toEqual([]);
  });

  it('the root and the operator console set a template, and no page writes the brand into a title', () => {
    expect(readFileSync(join(app, 'layout.tsx'), 'utf8')).toContain('template:');
    expect(readFileSync(join(app, '(ops)', 'ops', 'layout.tsx'), 'utf8')).toContain('template:');
    const branded = files.filter(
      (f) => /\.tsx?$/.test(f) && /title: [^\n]*· \$\{t\('app\.title'\)\}/.test(readFileSync(f, 'utf8')),
    );
    expect(branded.map(rel)).toEqual([]);
  });
});
