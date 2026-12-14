// One notation for a score on every page (AIV-P1-328): "68 of 100", "up to 84 if claims hold", and in full "68 of 100
// backed by evidence · up to 84 if claims hold". Never "68%", "68% match" or a bare ring. Pure: the words come in.

/** A backed score and its ceiling if every open claim holds. */
export type ScoreFigures = { backed: number; upTo: number };

type ScoreKey =
  'ranking.notScored' | 'score.ofHundred' | 'score.backed' | 'score.upToCompact' | 'score.backedUpToCompact';

/** The translator, root namespace (`useTranslations()` or `getTranslations()`). */
export type ScoreWords = (key: ScoreKey, values?: Record<string, number>) => string;

/** A score's words: `scale` beside the bar, `upTo` under it (null with no open claim), `caption` as its full name. */
export type ScoreText = { scale: string; upTo: string | null; caption: string };

/**
 * The words for a score. Nothing behind it (null) reads "Not yet scored" in every part, never 0 or a blank bar. A
 * one figure everywhere: the exact "up to", never a band's range (AIV-P1-488); a claims-only row's band only orders it.
 */
export function formatScore(t: ScoreWords, score: ScoreFigures | null): ScoreText {
  if (!score) {
    const none = t('ranking.notScored');
    return { scale: none, upTo: null, caption: none };
  }
  const { backed, upTo } = score;
  // SAFETY: the claim range is only ever "up to", beside the backed number; it never replaces it (AGENTS.md 1.6).
  if (upTo <= backed)
    return { scale: t('score.ofHundred', { score: backed }), upTo: null, caption: t('score.backed', { backed }) };
  return {
    scale: t('score.ofHundred', { score: backed }),
    upTo: t('score.upToCompact', { upTo }),
    caption: t('score.backedUpToCompact', { backed, upTo }),
  };
}

/** A ranking row's score in the shared shape; null when it is not scored yet. */
export const scoreOf = (score: { backedScore: number; upperBound: number } | null) =>
  score && { backed: score.backedScore, upTo: score.upperBound };
