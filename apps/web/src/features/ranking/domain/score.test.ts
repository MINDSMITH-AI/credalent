import { getTranslations } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { formatScore, type ScoreFigures, type ScoreText } from './score.ts';

// AIV-P1-328: one notation for a score on every page, "68 of 100" with "up to 84 if claims hold".
describe('formatScore', () => {
  it.each<[string, ScoreFigures | null, ScoreText]>([
    [
      'backed only: no "up to"',
      { backed: 72, upTo: 72 },
      { scale: '72 of 100', upTo: null, caption: '72 of 100 backed by evidence' },
    ],
    [
      'a claim range',
      { backed: 68, upTo: 84 },
      {
        scale: '68 of 100',
        upTo: 'up to 84 if claims hold',
        caption: '68 of 100 backed by evidence · up to 84 if claims hold',
      },
    ],
    [
      'a claims-only row states its exact figure, never its band (AIV-P1-488)',
      { backed: 0, upTo: 24 },
      {
        scale: '0 of 100',
        upTo: 'up to 24 if claims hold',
        caption: '0 of 100 backed by evidence · up to 24 if claims hold',
      },
    ],
    ['none: nothing behind it', null, { scale: 'Not yet scored', upTo: null, caption: 'Not yet scored' }],
  ])('%s', async (_, score, expected) => {
    const t = await getTranslations('en', 'Asia/Dubai');
    expect(formatScore(t, score)).toEqual(expected);
  });

  // SAFETY: mutation check: `scale` built from `upTo` instead of `backed` -> the 'a claim range' case above failed
  it('never prints a percentage, "match" or "best"', async () => {
    const t = await getTranslations('en', 'Asia/Dubai');
    const text = Object.values(formatScore(t, { backed: 68, upTo: 84 })).join(' ');
    expect(text).not.toMatch(/%|match|best/i);
  });
});
