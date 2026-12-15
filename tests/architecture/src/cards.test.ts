import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = join(import.meta.dirname, '..', '..', '..');

/**
 * Every card in the web app is the shared `Card` from `@credalent/ui`, so a change to Card reaches every page
 * (AIV-P1-505, AIV-P1-524). A class expression with `rounded-card` (or `rounded-[...]`) and a border is a hand-built card.
 * The files below are the only exceptions. Each entry: the file (under apps/web/src/features), how many such
 * expressions it may hold, and why. The count is exact, so a new hand-built card in a listed file fails too.
 */
export const ALLOWED: readonly (readonly [string, number, string])[] = [
  [
    'shell/components/WorkspaceSwitcher.tsx',
    1,
    'a popover menu that is a list (ul role="menu"); Card wraps its body in a div',
  ],
  [
    'ranking/components/RankingToolbar.tsx',
    1,
    'the columns menu is a fieldset with a screen-reader-only legend; Card draws a visible one',
  ],
  ['ops/components/FeatureMaster.tsx', 1, 'a flow step tile whose arrow is drawn outside its box; Card clips overflow'],
  ['marketing-home/components/EvidenceCard.tsx', 1, 'a motion.div with its own tilt, not a plain element'],
  ['public-jobs/components/JobDetail.tsx', 1, 'the apply bar: a bottom bar on phones, a card from lg'],
];

const FEATURES = 'apps/web/src/features/';
const STRING = /"[^"\n]*"|'[^'\n]*'|`[^`]*`/g;
const ROUNDED = /\brounded-(?:card|\[[^\]\s]+\])/;
const BORDER = /(?:^|[\s:"'`])border(?:-|[\s"'`])/;

/** A class text that draws a card: rounded-card (or rounded-[..]) and a border, anywhere in it. */
export const isHandBuilt = (text: string) => ROUNDED.test(text) && BORDER.test(text);

/** The text of each `className=` or `contentClassName=` value (a string, or a `{...}` expression with its braces balanced) and each `cn(...)`/`cx(...)` call. */
export function classNameExpressions(source: string): { text: string; line: number }[] {
  const found: { text: string; line: number }[] = [];
  for (const match of source.matchAll(/\b\w*[cC]lassName=|\b(?:cn|cx)\(/g)) {
    const start = (match.index ?? 0) + match[0].length;
    let end = start;
    if (match[0].endsWith('(')) {
      for (let depth = 1; end < source.length; end++) {
        if (source[end] === '(') depth++;
        else if (source[end] === ')' && --depth === 0) break;
      }
    } else if (source[start] === '{') {
      for (let depth = 0; end < source.length; end++) {
        if (source[end] === '{') depth++;
        else if (source[end] === '}' && --depth === 0) break;
      }
    } else if (source[start] === '"' || source[start] === "'") end = source.indexOf(source[start], start + 1);
    found.push({ text: source.slice(start, end + 1), line: source.slice(0, start).split('\n').length });
  }
  return found;
}

/** Lines of the hand-built cards in one file: each class expression as a whole, and each string alone (a constant). */
export function handBuiltLines(source: string): number[] {
  const lines = new Set<number>();
  const whole = classNameExpressions(source);
  for (const { text, line } of whole) if (isHandBuilt(text)) lines.add(line);
  for (const m of source.matchAll(STRING)) {
    const line = source.slice(0, m.index).split('\n').length;
    // A string already inside a className expression is counted with it.
    const inside = whole.some(
      (e) => e.text.includes(m[0]) && line >= e.line && line <= e.line + e.text.split('\n').length - 1,
    );
    if (!inside && isHandBuilt(m[0])) lines.add(line);
  }
  return [...lines].toSorted((a, b) => a - b);
}

/** Hand-built cards per file. */
const handBuilt = () => {
  const files = execFileSync('git', ['ls-files', '-z', FEATURES], { cwd: repoRoot, encoding: 'utf8' })
    .split('\0')
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$|\/generated\//.test(file));
  const found = new Map<string, number[]>();
  for (const file of files) {
    const lines = handBuiltLines(readFileSync(join(repoRoot, file), 'utf8'));
    if (lines.length > 0) found.set(file.slice(FEATURES.length), lines);
  }
  return found;
};

describe('Every card is the shared Card (AIV-P1-505, AIV-P1-524)', () => {
  // SAFETY: mutation check: added a `rounded-card border border-border` class string to features/desk/components/ActionCards.tsx -> this test failed, naming apps/web/src/features/desk/components/ActionCards.tsx:<line>
  // SAFETY: mutation check: made handBuiltLines read only single strings (not the whole className) -> "sees the whole className expression" failed for the cn() and template forms
  it('only the listed files hand-build a card-shaped box, and no more than listed', () => {
    const allowed = new Map(ALLOWED.map(([file, count]) => [file, count]));
    const over = [...handBuilt()]
      .filter(([file, lines]) => lines.length > (allowed.get(file) ?? 0))
      .flatMap(([file, lines]) => lines.map((line) => `${FEATURES}${file}:${line}`));
    expect(over, 'A hand-built card: use Card from @credalent/ui (AIV-P1-505)').toEqual([]);
  });

  it('every listed exception still exists, with its exact count', () => {
    const found = handBuilt();
    const stale = ALLOWED.filter(([file, count]) => found.get(file)?.length !== count).map(([file]) => file);
    expect(stale).toEqual([]);
  });

  it.each([
    ['one literal with rounded-[..]', '<div className="rounded-[12px] border border-border bg-surface p-6" />'],
    ['cn() with a conditional border', '<div className={cn("rounded-card", active && "border border-border")} />'],
    ['a template literal', '<div className={`rounded-card ${tone} border`} />'],
    ['two literals in one cn()', '<div className={cn("rounded-card", "border")} />'],
    ['a cn() kept in a constant', 'const box = cn("rounded-card", "border");'],
    ['contentClassName', '<Card contentClassName={cn("rounded-card", "border")} />'],
  ])('sees the whole className expression: %s', (_name, source) => {
    expect(handBuiltLines(source)).toEqual([1]);
  });

  it('does not flag a box with no border or no rounding', () => {
    expect(handBuiltLines('<div className="rounded-card bg-surface" /><i className="border border-border" />')).toEqual(
      [],
    );
  });
});
