'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Skeleton, StatusBadge, type StatusBadgeStatus } from '@credalent/ui';
import type { AnswerRow, AnswersView } from '../domain/answers.ts';
import { competencyAnchor } from '../domain/profile.ts';
import { CredentialForm, type CredentialAction } from './ReviewForm.tsx';

// "Answers to your request" (AIV-P1-276), under "The proof behind it" on Candidate at a glance (board S.4).
// Deviation: SimpleCandidate.dc.html draws no such block; it follows the evidence card's section heading, rows and
// shared StatusBadge (icon, word and colour together, DESIGN.md), the ticket's spec, until the canvas draws one. The
// proof rows' leading kind icon is not ported: each row already says what was sent in words.
// shortcut: the waiting line dates the request "6 Dec 2026" (medium date) where the ticket writes "6 Dec"; drop the year
// if recruiters find it noisy.

// Neutral, not a verdict: an answer read only as a claim counts zero and says the next step (AIV-P1-777).
const BADGE: Record<NonNullable<AnswerRow['status']>, StatusBadgeStatus> = {
  used: 'informational',
  claim: 'informational',
  contradicts: 'contradiction',
  not_inspected: 'needsValidation',
};

function Answer({
  row,
  claims,
  record,
}: {
  row: AnswerRow;
  claims: { id: string; text: string }[];
  record?: CredentialAction | undefined;
}) {
  const t = useTranslations('candidateProfile.answers');
  const asks = useTranslations('evidenceRequests.asksFor');
  const name = row.linkItem ? t('linkItem') : row.name;
  const what =
    row.answer === 'file'
      ? (row.fileName ?? t('file'))
      : row.answer === 'link'
        ? t('link')
        : row.answer === 'note'
          ? t('note')
          : row.answer === 'cannot_share'
            ? t('cannotShare')
            : t('none');
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border py-3 first:border-t-0">
      <span className="flex min-w-0 flex-[1_1_220px] flex-col gap-1">
        <span className="text-body font-normal text-text">{name}</span>
        <span className="text-meta text-text-2">
          {row.answeredAt && row.answer ? t('given', { what, at: row.answeredAt }) : what}
        </span>
        {row.next && <span className="text-meta text-text-2">{t(`next.${row.next}`)}</span>}
        {row.asked && (
          <span className="text-meta text-text-2">
            {t(`asked.${row.asked.state}`, { what: asks(row.asked.for), at: row.asked.at })}
          </span>
        )}
        {row.asked?.credential && (
          <span className="text-meta text-text-2">
            {t(row.asked.credential.confirmed ? 'credentialConfirmed' : 'credential', {
              issuer: row.asked.credential.issuer,
              name: row.asked.credential.name,
            })}
          </span>
        )}
      </span>
      {row.status && <StatusBadge status={BADGE[row.status]} label={t(`status.${row.status}`)} />}
      {(row.status === 'used' || row.status === 'claim') && !row.linkItem && (
        <a
          href={`#${competencyAnchor(row.competencyId)}`}
          className="inline-flex min-h-11 items-center text-meta text-text underline underline-offset-2 pointer-coarse:min-h-11"
        >
          {t('seeCard', { competency: row.name })}
        </a>
      )}
      {/* SAFETY: only a viewer who may open raw candidate files gets the way to one (AGENTS.md 1.9). */}
      {row.href && (
        <a
          href={row.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center text-meta font-normal text-text underline underline-offset-2 pointer-coarse:min-h-11"
        >
          {t('inspect')} <span className="sr-only">{t('inspectWhat', { competency: name })}</span>
        </a>
      )}
      {record && row.asked && !row.asked.credential?.confirmed && (
        <CredentialForm action={record} certificate={row.asked.for === 'certificate'} claims={claims} />
      )}
    </li>
  );
}

/** The block, or what stands in for it: still loading, or not loaded with a way to try again. */
export function RequestAnswers({
  answers,
  retryHref,
  record = {},
}: {
  answers: AnswersView | 'failed';
  retryHref: string;
  /** The "Record details" action of each received assessment or certificate, by source id. */
  record?: Record<string, CredentialAction>;
}) {
  const t = useTranslations('candidateProfile.answers');
  return (
    <Card>
      <section aria-labelledby="answers" className="flex flex-col gap-2">
        <h2 id="answers" tabIndex={-1} className="scroll-mt-6 font-display text-section text-text">
          {t('title')}
        </h2>
        {answers === 'failed' ? (
          <p className="text-body text-text-2">
            {t('failed')}{' '}
            <a href={retryHref} className="font-normal text-text underline underline-offset-2">
              {t('retry')}
            </a>
          </p>
        ) : (
          <>
            {!answers.answered && <p className="text-body text-text-2">{t('waiting', { sent: answers.sentAt })}</p>}
            {/* What was asked for by name is listed while waiting too (AIV-P1-561). */}
            {(answers.answered || answers.rows.some((row) => row.asked)) && (
              <ul className="flex flex-col">
                {answers.rows
                  .filter((row) => answers.answered || row.asked)
                  .map((row) => (
                    <Answer
                      key={row.competencyId}
                      row={row}
                      claims={answers.claims ?? []}
                      record={row.asked?.recordSourceId ? record[row.asked.recordSourceId] : undefined}
                    />
                  ))}
              </ul>
            )}
          </>
        )}
      </section>
    </Card>
  );
}

export function RequestAnswersLoading() {
  const t = useTranslations('candidateProfile.answers');
  return (
    <Card>
      {/* The Inbox links to #answers before the block streams in: the anchor waits here meanwhile. */}
      <output id="answers" aria-label={t('loading')} className="flex scroll-mt-6 flex-col gap-2">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </output>
    </Card>
  );
}
