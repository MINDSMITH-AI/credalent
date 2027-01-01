'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { roundLabelKey, shownStage, stageLineIsStage, type CandidateRow } from '../domain/ranking.ts';

/**
 * Where an applicant is: their current interview round ("Round 1 on 20 Nov", "Round 1 today, 14:00", "Round 1
 * complete", AIV-P2-007), else their intake stage ("New"); a recorded decision outranks a held round (AIV-P1-689). Shared by the ranking and Candidates (all jobs).
 */
export function StageLine({
  row,
  assessed,
}: {
  row: Pick<CandidateRow, 'stage' | 'interview' | 'hired'> & Partial<Pick<CandidateRow, 'score' | 'noEvidence'>>;
  /** Set where the row carries no score to tell by (the profile). */
  assessed?: boolean;
}) {
  const t = useTranslations('ranking');
  const timeZone = useTimeZone();
  const { interview } = row;
  if (stageLineIsStage(row) || !interview)
    return t(`stages.${assessed && row.stage === 'assessing' ? 'assessed' : shownStage(row)}`);
  return t(`roundLine.${roundLabelKey(interview)}`, {
    round: interview.roundName ?? t('roundNumber', { n: interview.round }),
    // Unused by the lines with no time.
    at: new Date(interview.scheduledAt ?? 0),
    zone: zoneLabel(timeZone),
  });
}
