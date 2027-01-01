'use client';

import { useTranslations } from '@credalent/i18n/react';
import { IconButton, StatusBadge, type StatusBadgeStatus } from '@credalent/ui';
import { RefreshCw } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { CvRetryView, CvState, CvView } from '../domain/cvStatus.ts';

// AIV-P1-165 §7 and AIV-P1-134: a not-yet-scored CV's state, with an icon and a word (never colour alone), and a
// secondary "Try again" where a person can do something. Shared by the ranking row and the profile.
// Deviation: neither the Candidates nor the Candidate artboard draws a CV status; the shared StatusBadge carries it.

// The parse statuses keep the words AIV-P1-025 gave them (`evidence.cvStatus.*`).
const WORDS = {
  reading: 'pending',
  waiting: 'waiting',
  unreadable: 'unreadable',
  refused: 'refused',
  needs_name: 'needsName',
  failed: 'failed',
  stuck: 'stuck',
  assessing: 'assessing',
  couldNotAssess: 'couldNotAssess',
  notAssessedRefused: 'notAssessedRefused',
  noCv: 'noCv',
  received: 'received',
  afterApproval: 'afterApproval',
  nothingFound: 'nothingFound',
  notAssessed: 'notAssessed',
  budgetUsed: 'budgetUsed',
  notInspected: 'notInspected',
} as const satisfies Record<CvState, string>;

const BADGE: Record<CvState, StatusBadgeStatus> = {
  reading: 'informational',
  waiting: 'informational',
  assessing: 'informational',
  noCv: 'informational',
  received: 'informational',
  afterApproval: 'informational',
  unreadable: 'needsValidation',
  refused: 'needsValidation',
  needs_name: 'needsValidation',
  failed: 'needsValidation',
  stuck: 'needsValidation',
  couldNotAssess: 'needsValidation',
  notAssessedRefused: 'needsValidation',
  nothingFound: 'needsValidation',
  notAssessed: 'informational',
  budgetUsed: 'needsValidation',
  notInspected: 'informational',
};

export function CvStatusLine({
  cv,
  name,
  retry,
  readingLabel,
  compact = false,
}: {
  cv: CvView;
  /** Who the CV is: names "Try again" for a screen reader, among many rows. */
  name: string;
  /** Only for admins and recruiters, who may retry. */
  retry?: CvRetryView | undefined;
  /** The words for a CV being read, or about to be, where a list says "Reading CV…" (AIV-P1-705). */
  readingLabel?: string;
  /** In a table cell (AIV-P1-801): short words for a CV that gave nothing usable, the whole sentence on hover. */
  compact?: boolean;
}) {
  const t = useTranslations('evidence.cvStatus');
  const target = cv.retry;
  const reading = cv.state === 'reading' || cv.state === 'received' ? readingLabel : undefined;
  const problem = target && retry?.problemFor(target);
  const label =
    reading ??
    (cv.uncited
      ? t('uncited', { count: cv.uncited })
      : t(cv.named ? (target ? 'named' : 'notAssessed') : WORDS[cv.state]));
  const short = compact && cv.state === 'nothingFound';
  return (
    <span
      className={`inline-flex flex-wrap items-center gap-2 ${compact ? 'max-w-52' : ''}`}
      title={short ? label : undefined}
    >
      <StatusBadge
        status={BADGE[cv.state]}
        label={short ? t(cv.uncited ? 'uncitedShort' : 'nothingFoundShort') : label}
        // Any other long status wraps in its cell, never widening the table.
        {...(compact && { className: 'whitespace-normal' })}
      />
      {/* The tooltip is the pointer's only: a screen reader gets the whole sentence here. */}
      {short && <span className="sr-only">{label}</span>}
      {target && retry && (
        <IconButton
          icon={<RefreshCw className="size-4" aria-hidden="true" />}
          label={t(target.kind === 'reassess' ? 'reassess' : 'retry')}
          disabled={retry.pending}
          aria-label={t(target.kind === 'reassess' ? 'reassessFor' : 'retryFor', { name })}
          onClick={() => retry.onRetry(target)}
        />
      )}
      {cv.anotherCv && (
        // Opens the message to this candidate; nothing is sent until a person confirms there (AGENTS.md 1.5).
        <Link
          href={cv.anotherCv as Route}
          aria-label={t('anotherCvFor', { name })}
          className="text-meta font-bold text-text underline underline-offset-2"
        >
          {t('anotherCv')}
        </Link>
      )}
      {problem && <output className="text-meta text-text-2">{t(`retryProblem.${problem}`)}</output>}
    </span>
  );
}
