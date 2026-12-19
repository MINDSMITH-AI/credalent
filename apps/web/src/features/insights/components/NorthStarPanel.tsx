'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Panel } from '@credalent/ui';
import { figure, hiresOf, type MetricReading } from '../domain/value.ts';

// AIV-P1-516: the North star band of R-Impact (docs/01-design/artboards/R-Impact.dc.html). Deviations:
// - the artboard's "down from 5.0" and its Before / Now / Pilot target bars are not drawn here: the card below keeps
//   the baseline, target, projection and observed rows, each with its basis (AGENTS.md 1.7), and a projection is
//   hatched there, never a solid bar;
// - no "North star" eyebrow: the copy lint keeps that jargon out (AIV-P1-327);
// - with no completed hire the headline says "Not yet available", never a figure;
// - the Observed marker is said in words ("Observed."), as the panel's ink ground has no marker colours.

export function NorthStarPanel({ reading }: { reading: MetricReading }) {
  const t = useTranslations('value.northStar');
  const tBasis = useTranslations('insights.basis');
  const observed = figure('interviews_per_completed_hire', reading.actual);
  const small = 'note' in reading.actual && reading.actual.note === 'small_sample';
  return (
    <Panel section title={t('headline', { value: observed ?? tBasis('not_yet_available') })}>
      {observed === null
        ? t('noHire')
        : `${t('hires', { count: hiresOf(reading), small: String(small) })}. ${tBasis('observed')}.`}
    </Panel>
  );
}
