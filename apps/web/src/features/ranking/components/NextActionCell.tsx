'use client';
// AIV-P1-465 deviation: no artboard draws Restore to job here; placed as the ticket says until the canvas does.

import { useTranslations } from '@credalent/i18n/react';
import { Button } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { scorecardHref } from '@/features/interviews/domain/interviews.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { nextAction } from '../domain/nextAction.ts';
import { labelName, type CandidateRow } from '../domain/ranking.ts';

/** Remove from job (AIV-P1-465): opens its preview for one row, or restores a removed one. */
export type RemoveRowView = {
  onRemove: (row: CandidateRow) => void;
  onRestore: (row: CandidateRow) => void;
  pending: boolean;
};

// One look for every next step, whether it opens a page or a preview (AIV-P1-530).
const NEXT_ACTION =
  'inline-flex min-h-11 cursor-pointer items-center font-bold whitespace-nowrap text-action-text underline underline-offset-2';

/**
 * The row's next step (AIV-P1-332), from the shared `nextAction`: the ranking and Candidates show the same one. Invite
 * and Request evidence are buttons that open their previews where the page holds them (`onInvite`, `onRequest`), links
 * to where they are done with `links` (Candidates), and words alone for a member who may not take them.
 */
export function NextActionCell({
  row,
  jobId,
  onInvite,
  onRequest,
  links = false,
}: {
  row: CandidateRow;
  jobId: string;
  onInvite?: (() => void) | undefined;
  onRequest?: (() => void) | undefined;
  links?: boolean;
}) {
  const t = useTranslations('ranking');
  const next = nextAction(row);
  if (!next) return null;
  const name = labelName(row, t('unnamed'), t('nameNotRead'));
  const round = (n: number, roundName: string | null) => roundName ?? t('roundNumber', { n });
  // Each href is built from opaque ids, which typed routes cannot check.
  const link = (href: string, label: string) => (
    <Link href={href as Route} aria-label={t('next.for', { action: label, name })} className={NEXT_ACTION}>
      {label}
    </Link>
  );
  // SAFETY: a state change only opens its preview; nothing changes until a person confirms (AGENTS.md 1.5).
  const act = (label: string, onClick: (() => void) | undefined, href: string) =>
    onClick ? (
      <button
        type="button"
        aria-label={t('next.for', { action: label, name })}
        onClick={onClick}
        className={NEXT_ACTION}
      >
        {label}
      </button>
    ) : links ? (
      link(href, label)
    ) : (
      <span>{label}</span>
    );
  switch (next.kind) {
    case 'openPack':
      return link(jobPageHref(jobId, 'pack'), t('next.openPack'));
    case 'openScorecard':
      return link(scorecardHref(next.interviewId), t('openScorecard'));
    case 'schedule':
      return link('/app/interviews', t('scheduleRound', { round: round(next.round, next.roundName) }));
    case 'openRound':
      return link(scorecardHref(next.interviewId), t('next.openRound', { round: round(next.round, next.roundName) }));
    case 'recordDecision':
      return link(jobPageHref(jobId, 'pack'), t('next.recordDecision', { round: round(next.round, next.roundName) }));
    case 'invite':
      // The ranking's ?invite= opens the choose preview for this application (AIV-P1-266).
      return act(t('next.invite'), onInvite, `${jobPageHref(jobId, 'candidates')}?invite=${row.id}`);
    case 'requestEvidence':
      // The profile holds "Request evidence" with its preview (AIV-P1-264).
      return act(t('next.requestEvidence'), onRequest, profileHref(row.personId, jobId));
  }
}

/** "Restore to job" on a removed row (AIV-P1-465): it returns to the stage it was removed from. */
export function RestoreButton({ row, remove }: { row: CandidateRow; remove: RemoveRowView }) {
  const t = useTranslations('removeFromJob');
  const tr = useTranslations('ranking');
  return (
    <Button
      size="compact"
      variant="secondary"
      disabled={remove.pending}
      aria-label={t('restoreFor', { name: labelName(row, tr('unnamed'), tr('nameNotRead')) })}
      onClick={() => remove.onRestore(row)}
    >
      {remove.pending ? t('restoring') : t('restore')}
    </Button>
  );
}
