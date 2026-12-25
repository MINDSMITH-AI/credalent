'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card, StatusBadge } from '@credalent/ui';
import type { ToldUsRow, ToldUsView } from '../domain/toldUs.ts';
import { ReviewForm, type ReviewAction } from './ReviewForm.tsx';

// "You told us" (AIV-P2-163), under "Answers to your request" on Candidate at a glance. Deviation: SimpleCandidate.dc.html
// draws no such block (the ticket asks the owner to add it); it follows "Answers to your request": the card, its section
// heading and rows, the shared StatusBadge for a work sample waiting for review (icon, word and colour together). The
// lead line says these answers are not checked, and only a work sample a person reviewed counts (AIV-P2-114), so nothing
// else here reads as evidence (AGENTS.md 1.6).

function Answer({ row, review }: { row: ToldUsRow; review?: ReviewAction | undefined }) {
  const ratings = useTranslations('scorecard.ratings');
  const t = useTranslations('candidateProfile.toldUs');
  const format = useFormatter();
  const { answer } = row;
  const what =
    answer.kind === 'text'
      ? answer.text
      : answer.kind === 'number'
        ? format.number(answer.value)
        : answer.kind === 'yesNo'
          ? t(answer.yes ? 'yes' : 'no')
          : answer.kind === 'choices'
            ? format.list(answer.choices, { type: 'conjunction' })
            : answer.kind === 'file'
              ? t('file')
              : answer.kind === 'link'
                ? (answer.link ?? t('link'))
                : answer.kind === 'declined'
                  ? t('declined', { named: row.competency ? 'yes' : 'no', competency: row.competency ?? '' })
                  : answer.kind === 'workSample'
                    ? null
                    : t('none');
  return (
    <li className="flex flex-col gap-1 border-t border-border py-3 first:border-t-0">
      <span className="text-meta font-bold text-text">{row.label}</span>
      {row.competency && (
        <span className="text-meta text-text-2">{t('workSampleFor', { competency: row.competency })}</span>
      )}
      {what !== null && <span className="text-body whitespace-pre-line text-text">{what}</span>}
      {answer.kind === 'workSample' && (
        <>
          {row.review ? (
            <StatusBadge status="informational" label={t('workSampleReviewed', { rating: ratings(row.review) })} />
          ) : (
            <StatusBadge status="needsValidation" label={t('workSample')} />
          )}
          {row.workText && (
            <details>
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-meta underline underline-offset-2">
                {t('readAnswer')}
              </summary>
              <p className="text-body whitespace-pre-line text-text">{row.workText}</p>
            </details>
          )}
        </>
      )}
      {row.aiUse && <span className="text-meta text-text-2">{t('aiUse', { text: row.aiUse })}</span>}
      {row.toReview && review && <ReviewForm action={review} {...row.toReview} />}
      {/* SAFETY: only a viewer who may open raw candidate files gets the way to one (AGENTS.md 1.9). */}
      {row.href && (
        <a
          href={row.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center self-start text-meta font-normal text-text underline underline-offset-2"
        >
          {t('inspect')} <span className="sr-only">{t('inspectWhat', { label: row.label })}</span>
        </a>
      )}
    </li>
  );
}

/** The block, or its failure line with a way to try again. */
export function ToldUs({
  view,
  retryHref,
  review = {},
}: {
  view: ToldUsView | 'failed';
  retryHref: string;
  /** The review action of each work sample this member may review, by question id. */
  review?: Record<string, ReviewAction>;
}) {
  const t = useTranslations('candidateProfile.toldUs');
  return (
    <Card>
      <section aria-labelledby="told-us" className="flex flex-col gap-2">
        <h2 id="told-us" className="font-display text-section text-text">
          {t('title')}
        </h2>
        <p className="text-meta text-text-2">
          {t(view !== 'failed' && view.rows.some((r) => r.type === 'work_sample') ? 'leadWork' : 'lead')}
        </p>
        {view === 'failed' ? (
          <p className="text-body text-text-2">
            {t('failed')}{' '}
            <a href={retryHref} className="font-normal text-text underline underline-offset-2">
              {t('retry')}
            </a>
          </p>
        ) : view.answered ? (
          <ul className="flex flex-col">
            {view.rows.map((row) => (
              <Answer key={row.id} row={row} review={review[row.id]} />
            ))}
          </ul>
        ) : (
          <p className="text-body text-text-2">{t('waiting', { sent: view.sentAt })}</p>
        )}
      </section>
    </Card>
  );
}
