import type { getTranslations } from '@credalent/i18n';
import { Mix, Ring } from '@credalent/ui';
import { heroCandidate as h } from '../domain/hero.ts';
import { howSteps } from '../domain/sections.ts';
import type { Step } from './HowItWorks.tsx';

// AIV-P1-531: the illustrative QA role uses the four published demo weights from tools/seed/src/cast.ts.
export function hiringExamples(t: Awaited<ReturnType<typeof getTranslations>>, ringLabel: string): Step[] {
  const weights = [
    [t('home.card.competency'), h.weight],
    [t('home.tour.release'), 25],
    [t('home.tour.defects'), 20],
    [t('home.tour.strategy'), 20],
  ] as const;
  const examples = {
    define: (
      <>
        <h3>{t('home.tour.guide')}</h3>
        {weights.map(([name, weight]) => (
          <div key={name} className="mt-3 text-body">
            <p className="flex justify-between gap-2">
              {name}
              <b>{t('home.tour.weight', { weight })}</b>
            </p>
            <div className="mt-1.5 h-1.5 rounded-full bg-score-track">
              <div className="h-full rounded-full bg-score-fill" style={{ width: weight + '%' }} />
            </div>
          </div>
        ))}
      </>
    ),
    collect: (
      <>
        <h3>{t('home.card.name')}</h3>
        <p>
          {t('home.card.competency')} {t('home.card.weight', h)}
        </p>
        <blockquote>
          {t('home.card.evidence')}
          <br />
          {t('home.card.sourceRepo')}
        </blockquote>
        <p>{t('home.tour.mix')}</p>
        <Mix
          backed={5}
          claim={3}
          unknown={2}
          label={t('home.how.mixLabel', { backed: 5, claim: 3, unknown: 2 })}
          unavailableLabel={t('home.card.unavailable')}
        />
      </>
    ),
    score: (
      <>
        <h3>{t('home.tour.interview')}</h3>
        <p>{t('home.tour.gap')}</p>
        <blockquote>{t('home.tour.ask')}</blockquote>
        <p>{t('home.tour.listen')}</p>
      </>
    ),
    decide: (
      <>
        <h3>{t('home.tour.shortlist')}</h3>
        <div className="my-4 flex items-center gap-3">
          <Ring
            size="inline"
            value={h.backed}
            upTo={h.upTo}
            label={ringLabel}
            unavailableLabel={t('home.card.unavailable')}
          />
          <div>
            <b>{t('home.card.name')}</b>
            <p>{t('home.card.caption', h)}</p>
          </div>
        </div>
        <p>{t('home.tour.strength')}</p>
        <p>{t('home.tour.check')}</p>
      </>
    ),
  };
  return howSteps.map((key) => ({
    title: t(`home.how.steps.${key}.title`),
    caption: t(`home.how.steps.${key}.caption`),
    example: examples[key],
  }));
}
