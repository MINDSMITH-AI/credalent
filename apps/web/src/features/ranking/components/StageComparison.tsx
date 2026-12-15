'use client';
// Ranking redesign (15 Dec 2026): the stage chart (AIV-P1-035) no longer stands open as a large, mostly empty card.
// Deviation from the Candidates artboard, which draws it open: until someone scored has completed an interview round
// every dot sits in "Evidence assessed", which the table already shows, so one line says when the comparison appears;
// once one has, "Compare by interview stage" is a native disclosure, closed until opened, holding the same StageChart.

import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName } from '@credalent/ui';
import type { CandidateRow } from '../domain/ranking.ts';
import { hasStageData } from '../domain/stageChart.ts';
import { StageChart } from './StageChart.tsx';

/** `all`: every row on the job, which decides whether there is a comparison; `rows`: the filtered rows it charts. */
export function StageComparison({
  rows,
  all,
  anyAssessed,
}: {
  rows: CandidateRow[];
  all: CandidateRow[];
  anyAssessed: boolean;
}) {
  const t = useTranslations('ranking');
  if (!anyAssessed) return null;
  if (!hasStageData(all)) return <p className="text-meta text-text-2">{t('stageCompare.empty')}</p>;
  return (
    <details className="flex flex-col">
      <summary className={`${buttonClassName('secondary')} w-fit`}>{t('stageCompare.show')}</summary>
      <div className="pt-3">
        <StageChart rows={rows} anyAssessed={anyAssessed} />
      </div>
    </details>
  );
}
