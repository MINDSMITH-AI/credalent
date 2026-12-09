import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = join(import.meta.dirname, '..', '..', '..');

/**
 * The highlighter marks cited evidence and nothing else (AGENTS.md 4, DESIGN.md line 5). The exceptions DESIGN.md names
 * are frozen (AIV-P1-384): a new file may not use the token without an ADR that adds it to DESIGN.md and to this list.
 * Each entry: the files and the DESIGN.md exception that lets them.
 */
export const ALLOWED: readonly (readonly [RegExp, string])[] = [
  [/^packages\/ui\/src\/(?:styles\.css|EvidenceHighlight\.tsx)$/, 'the token itself, selection and cited evidence'],
  [/^packages\/ui\/src\/Logo\.tsx$/, 'the logo tick'],
  [/^apps\/web\/src\/app\/globals\.css$/, 'the pen-stroke sweep and the print rules for cited evidence'],
  [
    /^apps\/web\/src\/app\/\(marketing\)\/(?:page\.tsx|marketing\.css)$/,
    'the website headline and claims-tests-work line',
  ],
  [/^apps\/web\/src\/features\/marketing-home\/components\/ScrollSweep\.tsx$/, 'the website claims-tests-work line'],
  [
    /^apps\/web\/src\/features\/candidate-home\/components\/CandidateHome\.tsx$/,
    'the candidate home hero and Plus button',
  ],
  [/^apps\/web\/src\/features\/sign-in\/components\/AuthPage\.tsx$/, 'the sign-in and sign-up ink panel'],
  [/^apps\/web\/src\/features\/ranking\/components\/SimpleSummary\.tsx$/, 'Simple mode: the top pick'],
  [/^apps\/web\/src\/features\/compare\/components\/Compare\.tsx$/, 'Simple mode: the strongest on a skill'],
  [
    /^apps\/web\/src\/features\/interviews\/(?:components\/SummaryCards\.tsx|calendar\.css)$/,
    'the Interviews calendar',
  ],
  [/^apps\/web\/src\/features\/mcp-widgets\/generated\//, 'generated widget bundles carry the same tokens'],
];

const TOKEN =
  /(?:^|[^\w-])(?:bg|text|fill|stroke|border|ring|outline|decoration|from|via|to|shadow|accent|caret|divide)-hl(?:-text)?\b|var\(--hl\b|[\w]-hl\//;

const tracked = () =>
  execFileSync('git', ['ls-files', '-z', 'apps/web/src', 'packages/ui/src'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\0')
    .filter((file) => /\.(?:tsx?|css)$/.test(file) && !/\.test\.tsx?$/.test(file));

describe('The highlighter exception list is frozen (AIV-P1-384)', () => {
  // SAFETY: mutation check: added `bg-hl` to a new component outside the list -> this test failed
  it('only the allow-listed files use the highlighter token', () => {
    const misses = tracked().filter(
      (file) => TOKEN.test(readFileSync(join(repoRoot, file), 'utf8')) && !ALLOWED.some(([re]) => re.test(file)),
    );
    expect(misses).toEqual([]);
  });

  it('every allow-listed pattern still matches a file that uses the token', () => {
    const using = tracked().filter((file) => TOKEN.test(readFileSync(join(repoRoot, file), 'utf8')));
    const stale = ALLOWED.filter(([re]) => !using.some((file) => re.test(file))).map(([, why]) => why);
    // The generated bundles are tracked under features/mcp-widgets/generated, so none is stale unless it is deleted.
    expect(stale).toEqual([]);
  });

  it('DESIGN.md says the list is frozen', () => {
    expect(readFileSync(join(repoRoot, 'DESIGN.md'), 'utf8')).toContain('no exception is added without an ADR');
  });
});
