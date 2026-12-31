'use client';

import { useTranslations } from '@credalent/i18n/react';
import { MARKS, RATINGS, type Rating } from '@credalent/interviews';
import { Accordion, Card } from '@credalent/ui';

/**
 * What each answer does, defined once (AIV-P1-387, AIV-P1-288). The effects are the assessment's rule (RATING_TARGET).
 * Strongly shown reads as Medium: one interviewer's word is never a second source (AGENTS.md 1.6).
 */
function ScaleLines({ id }: { id: string }) {
  const t = useTranslations();
  const line = (label: string, effect: string) => (
    <div key={label}>
      <dt className="font-bold text-text">{t('scorecard.ratingLabel', { rating: label })}</dt>
      <dd>{effect}</dd>
    </div>
  );
  return (
    <div id={id} className="flex max-w-[72ch] flex-col gap-1 text-meta text-text-2">
      <p className="font-bold text-text">{t('scorecard.scale.ratings')}</p>
      <dl className="flex flex-col gap-1">
        {RATINGS.toReversed().map((r) => line(t(`scorecard.ratings.${r}`), t(`scorecard.ratingEffects.${r}`)))}
      </dl>
      <p className="mt-2 font-bold text-text">{t('scorecard.scale.marks')}</p>
      <dl className="flex flex-col gap-1">
        {MARKS.map((m) => line(t(`scorecard.marks.${m}`), t(`scorecard.markEffects.${m}`)))}
      </dl>
    </div>
  );
}

/** The live page's card (AIV-P1-514); the scorecard has it beside the rating instead (`RatingHelp`). */
export function RatingScale() {
  const t = useTranslations();
  return (
    <Card>
      <section aria-labelledby="rating-scale-title" className="flex flex-col gap-3">
        <h2 id="rating-scale-title" className="font-display text-section text-text">
          {t('scorecard.scale.title')}
        </h2>
        <ScaleLines id="rating-scale" />
      </section>
    </Card>
  );
}

/**
 * The scale beside a competency's rating (AIV-P1-714): the line says what the chosen rating does (AIV-P1-787), and
 * before a choice what "Not shown" does, as it lowers the evidence and needs a note; the whole scale is one fold away.
 * `rating-scale` describes the rating group.
 */
export function RatingHelp({ rating }: { rating: Rating | null }) {
  const t = useTranslations();
  return (
    <div className="flex flex-col gap-2">
      <p id="rating-effect" className="max-w-[72ch] text-meta text-text">
        <strong className="font-bold">
          {t('scorecard.ratingLabel', { rating: t(`scorecard.ratings.${rating ?? 'not_shown'}`) })}
        </strong>{' '}
        {t(`scorecard.ratingEffects.${rating ?? 'not_shown'}`)}
      </p>
      <Accordion title={t('scorecard.scale.title')}>
        <ScaleLines id="rating-scale" />
      </Accordion>
    </div>
  );
}
