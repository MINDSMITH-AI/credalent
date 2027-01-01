'use client';

import { useTranslations } from '@credalent/i18n/react';
import { DataTable, Pager, ValueBasis, type DataTableColumn } from '@credalent/ui';
import { useState } from 'react';
import { CvStatusLine } from '@/features/evidence-profile';
import type { CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import { PAGE_SIZE, type WaitingCv } from '../domain/jobEvidence.ts';

// AIV-P1-705 deviation: EvidenceNum.dc.html draws no applicant who is not assessed yet; they are a table of their own
// above the matrix, since they have no score, no coverage and no place in its order (AGENTS.md 1.7).
// Built outside the component, as the ranking's columns are.
const columns = (
  t: ReturnType<typeof useTranslations<'jobEvidence'>>,
  nameOf: (row: WaitingCv) => string,
  retry: CvRetryView,
): DataTableColumn<WaitingCv>[] => [
  { id: 'applicant', header: t('waiting.applicant'), cell: nameOf },
  {
    id: 'cv',
    header: t('waiting.cv'),
    cell: (row) => (
      // The basis stays on the row, beside its status: there is no score to give a column to (AGENTS.md 1.7, 4).
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <CvStatusLine cv={row.cv} name={nameOf(row)} retry={retry} readingLabel={t('waiting.reading')} />
        <ValueBasis basis="not-available" label={t('waiting.basis')} />
      </span>
    ),
  },
];

/** The applicants not assessed yet, whatever the reason (AIV-P1-799): who, where their CV stands, and "Try again" where a person can act. */
export function WaitingCvs({ rows, retry }: { rows: WaitingCv[]; retry: CvRetryView }) {
  const t = useTranslations('jobEvidence');
  const tRank = useTranslations('ranking');
  const tp = useTranslations('pager');
  const nameOf = (row: WaitingCv) =>
    row.title ? tRank('nameNotReadFile', { file: row.title }) : (row.name ?? t('unnamed'));
  const [asked, setPage] = useState(0);
  if (rows.length === 0) return null;
  const pages = Math.ceil(rows.length / PAGE_SIZE);
  // The list gets shorter as CVs are read: the last page there is, never an empty one.
  const page = Math.min(asked, pages - 1);
  const from = page * PAGE_SIZE;
  const shown = rows.slice(from, from + PAGE_SIZE);
  return (
    <section aria-labelledby="waiting-cvs" className="flex flex-col gap-2 self-stretch">
      <h2 id="waiting-cvs" className="font-display text-section text-text">
        {t('waiting.title', { count: rows.length })}
      </h2>
      <DataTable
        caption={t('waiting.caption')}
        columns={columns(t, nameOf, retry)}
        rows={shown}
        getRowId={(row) => row.personId}
        emptyMessage={null}
        footer={
          pages > 1 && (
            <Pager
              page={page}
              pages={pages}
              onPage={setPage}
              summary={tp('summary', { from: from + 1, to: from + shown.length, total: rows.length })}
              label={tp('label')}
              previousLabel={tp('previous')}
              nextLabel={tp('next')}
              status={tp('status', { page: page + 1, pages })}
            />
          )
        }
      />
    </section>
  );
}
