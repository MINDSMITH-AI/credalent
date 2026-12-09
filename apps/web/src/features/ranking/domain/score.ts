// One notation for a score on every page (AIV-P1-328): "68 of 100", "up to 84 if claims hold", and in full "68 of 100
// backed by evidence · up to 84 if claims hold". Never "68%", "68% match" or a bare ring. Pure: the words come in.

/** A backed score and its ceiling if every open claim holds; `band` is a claims-only row's shared range (AIV-P1-277). */
export type ScoreFigures = {
  backed: number;
  upTo: number;
  band?: { from: number; to: number } | null | undefined;
};

type ScoreKey =
  | 'ranking.notScored'
  | 'score.ofHundred'
  | 'score.backed'
  | 'score.upToCompact'
  | 'score.upToBandCompact'
  | 'score.backedUpToCompact'
  | 'score.backedUpToBandCompact';

/** The translator, root namespace (`useTranslations()` or `getTranslations()`). */
export type ScoreWords = (key: ScoreKey, values?: Record<string, number>) => string;

/** A score's words: `scale` beside the bar, `upTo` under it (null with no open claim), `caption` as its full name. */
export type ScoreText = { scale: string; upTo: string | null; caption: string };

/**
 * The words for a score. Nothing behind it (null) reads "Not yet scored" in every part, never 0 or a blank bar. A
 * claims-only row states its band's range, never an exact "up to" its band's order contradicts (AIV-P1-277).
 */
export function formatScore(t: ScoreWords, score: ScoreFigures | null): ScoreText {
  if (!score) {
    const none = t('ranking.notScored');
    return { scale: none, upTo: null, caption: none };
  }
  const { backed, upTo, band } = score;
  // SAFETY: the claim range is only ever "up to", beside the backed number; it never replaces it (AGENTS.md 1.6).
  if (upTo <= backed)
    return { scale: t('score.ofHundred', { score: backed }), upTo: null, caption: t('score.backed', { backed }) };
  const range = band && { from: band.from, to: band.to };
  return {
    scale: t('score.ofHundred', { score: backed }),
    upTo: range ? t('score.upToBandCompact', range) : t('score.upToCompact', { upTo }),
    caption: range
      ? t('score.backedUpToBandCompact', { backed, ...range })
      : t('score.backedUpToCompact', { backed, upTo }),
  };
}

/** A ranking row's score in the shared shape; null when it is not scored yet. */
export const scoreOf = (score: { backedScore: number; upperBound: number; band?: ScoreFigures['band'] } | null) =>
  score && { backed: score.backedScore, upTo: score.upperBound, band: score.band };
