'use client';

import { useTranslations } from '@credalent/i18n/react';
import { ScoreWithUncertainty } from '@credalent/ui';
import { formatScore, type ScoreFigures } from '../domain/score.ts';

/**
 * A score on any page (AIV-P1-328): the shared ScoreWithUncertainty in formatScore's words. `compact` is a table cell's
 * "68 of 100", bar and "up to 84 if claims hold"; otherwise the bar and the caption. Nothing behind it reads "Not yet
 * scored", never 0 or a blank bar.
 */
export function Score({ score, compact = false }: { score: ScoreFigures | null; compact?: boolean }) {
  const t = useTranslations();
  const text = formatScore(t, score);
  if (!score) return <span className="text-body text-text-2">{text.scale}</span>;
  return (
    <ScoreWithUncertainty
      compact={compact}
      backed={score.backed}
      upTo={score.upTo}
      scaleLabel={() => text.scale}
      backedLabel={() => text.caption}
      captionLabel={() => text.caption}
      upToLabel={() => text.upTo ?? ''}
      unavailableLabel={t('score.unavailable')}
    />
  );
}

export function SkillFit({ score }: { score: import('../domain/ranking.ts').CandidateScore['skillFit'] }) {
  const t = useTranslations('skillAssessment');
  if (!score) return <span>{t('pending')}</span>;
  return (
    <span className="flex min-w-40 flex-col gap-1 text-meta text-text-2">
      {t('title')}
      <Score score={score} compact />
      {t('coverage', score)}
    </span>
  );
}
