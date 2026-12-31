import { describe, expect, it } from 'vitest';
import { supportedLevel } from './codeReading.ts';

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
