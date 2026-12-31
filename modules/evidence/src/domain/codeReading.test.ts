import { describe, expect, it } from 'vitest';
import { excerptAtLevel, readingExcerpt, supportedLevel } from './codeReading.ts';

// AIV-P1-790: the level a code reading counts is held to what its findings' anchors support (AGENTS.md 1.6).
// SAFETY: mutation check: `supportedLevel` returned `level` unbounded -> every row whose level is above its anchors failed
describe('supportedLevel', () => {
  it.each([
    [5, [5, 1], 5],
    [5, [3, 3], 4],
    [4, [3, 1], 4],
    [4, [1, 1], 2],
    [3, [1], 2],
    [2, [5], 2],
    [1, [1], 1],
    [3, [], 1],
  ] as const)('level %i with findings at anchors %j counts as %i', (level, anchors, counted) => {
    expect(
      supportedLevel(
        level,
        anchors.map((anchorLevel) => ({ anchorLevel })),
      ),
    ).toBe(counted);
  });
});

it('excerptAtLevel names the new level and keeps every other word, digits included (AIV-P1-796)', () => {
  const finding = {
    anchorLevel: 1,
    observation: '',
    path: 'Level 5.spec.ts',
    startLine: 4,
    endLine: 9,
    excerpt: '',
  } as const;
  const at = (level: number) => readingExcerpt('Level 3 testing', level, [finding]);
  expect(excerptAtLevel(at(4), 2)).toBe(at(2));
});
