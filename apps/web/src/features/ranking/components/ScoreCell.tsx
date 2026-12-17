'use client';

import { useTranslations } from '@credalent/i18n/react';
import { NotAvailable } from '@credalent/ui';
import { CvStatusLine } from '@/features/evidence-profile';
import type { CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import { labelName, type CandidateRow } from '../domain/ranking.ts';
import { scoreOf } from '../domain/score.ts';
import { QuoteLine } from './QuoteLine.tsx';
import { ReasonLine } from './ReasonLine.tsx';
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
  jobId,
}: {
  row: CandidateRow;
  retry?: CvRetryView | undefined;
  /** With the job, the row's cited reason is the line under the score. */
  jobId?: string | undefined;
}) {
  const t = useTranslations();
  // Not scored yet: the row says where its CV is and, where a person can act, offers "Try again" (AIV-P1-165 §7).
  if (!row.score && row.cv)
    return (
      <CvStatusLine
        cv={row.cv}
        name={labelName(row, t('ranking.unnamed'), t('ranking.nameNotReadFile', { file: row.fileName ?? '' }))}
        retry={retry}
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
  // The score only (AIV-P1-332): "Re-assess" and "Show competencies" are in the row's "More actions" menu.
  return (
    <span className="flex min-w-44 flex-col">
      <Score compact score={scoreOf(row.score)} />
      {jobId && row.score.reason && (
        <ReasonLine reason={row.score.reason} glance={row.score.glance} personId={row.personId} jobId={jobId} />
      )}
      {/* AIV-P1-518: the cited words under the reason, which keeps naming the competency they back. */}
      {jobId && row.score.reason && row.score.quote && (
        <QuoteLine quote={row.score.quote} itemId={row.score.reason.itemId} personId={row.personId} jobId={jobId} />
      )}
    </span>
  );
}
