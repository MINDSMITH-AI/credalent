'use client';

import { useTranslations } from '@credalent/i18n/react';
import { NotAvailable } from '@credalent/ui';
import { CvStatusLine } from '@/features/evidence-profile';
import type { CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import { labelName, type CandidateRow } from '../domain/ranking.ts';
import { scoreOf } from '../domain/score.ts';
import { Score } from './Score.tsx';

// The ranked table's score and "Not yet available" (AIV-P1-034), shared with the choose-for-interview preview and
// Candidates. One notation, "68 of 100" with "up to 84 if claims hold" (AIV-P1-328).

export function NotYet() {
  const t = useTranslations('ranking');
  return <NotAvailable label={t('notYetAvailable')} />;
}

export function ScoreCell({
  row,
  retry,
  compact = false,
}: {
  row: CandidateRow;
  retry?: CvRetryView | undefined;
  /** In the ranked table's narrow score column: a CV's status never widens it (AIV-P1-801). */
  compact?: boolean;
}) {
  const t = useTranslations();
  // Not scored yet: the row says where its CV is and, where a person can act, offers "Try again" (AIV-P1-165 §7).
  if (!row.score && row.cv)
    return (
      <CvStatusLine
        cv={row.cv}
        name={labelName(row, t('ranking.unnamed'), t('ranking.nameNotReadFile', { file: row.fileName ?? '' }))}
        retry={retry}
        compact={compact}
      />
    );
  if (!row.score)
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        {t('ranking.notScored')}
        <NotYet />
        {/* AIV-P1-325: assessed, but nothing cited, so no match is shown. */}
        {row.noEvidence && <span className="text-meta text-text-2">{t('ranking.noEvidence')}</span>}
      </span>
    );
  // The score only (AIV-P1-332, AIV-P1-685): the cited reason is in the details, the actions in the row's menu.
  return (
    <span className="flex w-44 flex-col *:gap-y-0">
      <Score compact score={scoreOf(row.score)} />
    </span>
  );
}
