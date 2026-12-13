import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = join(import.meta.dirname, '..', '..', '..');

/**
 * Violet (`ai-*`) is reserved for the assistant (credalent-blue AgentBar, AIV-P1-504): only the drawer, the AgentBar and
 * the assistant tones of Chip, Note and Tile may use the tokens.
 */
export const ALLOWED = /^packages\/ui\/src\/(?:AssistantDrawer|Agent|Chip|Note|Tile)\.tsx$/;
const TOKEN =
  /(?:^|[^\w-])(?:bg|text|border|ring|fill|stroke|outline|decoration|shadow|divide)-ai-(?:bg|text|border)\b/;

export const usesViolet = (source: string) => TOKEN.test(source);

describe('ai-* tokens belong to the assistant (AIV-P1-504)', () => {
  // SAFETY: mutation check: added `text-ai-text` to packages/ui/src/Panel.tsx -> this test failed, naming that file
  it('only the assistant components use them', () => {
    const files = execFileSync('git', ['ls-files', '-z', 'apps/web/src', 'packages/ui/src'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .split('\0')
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|\/generated\//.test(f) && !ALLOWED.test(f));
    const offenders = files.filter((f) => usesViolet(readFileSync(join(repoRoot, f), 'utf8')));
    expect(offenders).toEqual([]);
  });

  it.each([
    ['bg-ai-bg', true],
    ['border-ai-border', true],
    ['text-ai-text', true],
    ['mail-text', false],
  ])('sees %s: %s', (cls, expected) => {
    expect(usesViolet(`<p className="${cls} p-4" />`)).toBe(expected);
  });
});
