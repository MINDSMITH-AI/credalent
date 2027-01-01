'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { Route } from 'next';
import Link from 'next/link';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { scorecardHref, type PlanNextView } from '@/features/interviews/domain/interviews.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { nextAction } from '../domain/nextAction.ts';
import { labelName, type CandidateRow } from '../domain/ranking.ts';

/** Remove from job (AIV-P1-465): opens its preview for one row, or restores a removed one. */
export type RemoveRowView = {
  onRemove: (row: CandidateRow) => void;
  onRestore: (row: CandidateRow) => void;
  pending: boolean;
};

const NEXT_ACTION =
  'inline-flex min-h-11 cursor-pointer items-center font-bold whitespace-nowrap text-action-text underline underline-offset-2';

/**
 * A row's next step as words and where it goes; `handler` marks the two that open a preview where the page holds one.
 * `planAfter`: the round is planned from this held interview first, by the person's click (AIV-P1-799).
 */
export type NextStep = {
  label: string;
  name: string;
  href: string;
  handler: 'invite' | 'request' | null;
  planAfter?: string;
};

/** The row's next step (AIV-P1-332), from the shared `nextAction`: the row menu and Candidates read the same one. */
export function useNextStep(row: CandidateRow, jobId: string): NextStep | null {
  const t = useTranslations('ranking');
  const next = nextAction(row);
  if (!next) return null;
  const name = labelName(row, t('unnamed'), t('nameNotRead'));
  const round = (n: number, roundName: string | null) => roundName ?? t('roundNumber', { n });
  const step = (label: string, href: string, handler: NextStep['handler'] = null): NextStep => ({
    label,
    name: t('next.for', { action: label, name }),
    href,
    handler,
  });
  switch (next.kind) {
    case 'openPack':
      return step(t('next.openPack'), jobPageHref(jobId, 'pack'));
    case 'openScorecard':
      return step(t('openScorecard'), scorecardHref(next.interviewId));
    case 'schedule':
      return {
        ...step(t('scheduleRound', { round: round(next.round, next.roundName) }), '/app/interviews'),
        ...(next.after && { planAfter: next.after }),
      };
    case 'openRound':
      return step(t('next.openRound', { round: round(next.round, next.roundName) }), scorecardHref(next.interviewId));
    case 'recordDecision':
      return step(t('next.recordDecision', { round: round(next.round, next.roundName) }), jobPageHref(jobId, 'pack'));
    case 'invite':
      // The ranking's ?invite= opens the choose preview for this application (AIV-P1-266).
      return step(t('next.invite'), `${jobPageHref(jobId, 'candidates')}?invite=${row.id}`, 'invite');
    case 'reviewAnswers':
      return step(t('next.reviewAnswers'), `${profileHref(row.personId, jobId)}#answers`);
    case 'requestEvidence':
      // The profile holds "Request evidence" with its preview (AIV-P1-264).
      return step(t('next.requestEvidence'), profileHref(row.personId, jobId), 'request');
  }
}

/**
 * The next step on Candidates: a link to where it is done, or words alone. The ranking holds it in the row menu
 * (RowMenu), so its rows stay one height.
 */
export function NextActionCell({
  row,
  jobId,
  planNext,
}: {
  row: CandidateRow;
  jobId: string;
  /** Plans the round a step names and opens Interviews; absent, the step is its link. */
  planNext?: PlanNextView | undefined;
}) {
  const step = useNextStep(row, jobId);
  const after = step?.planAfter;
  // SAFETY: plans a round with no time, contacts nobody and moves no stage; only this click does it (AGENTS.md 1.5).
  if (step && after && planNext)
    return (
      <button
        type="button"
        aria-label={step.name}
        className={NEXT_ACTION}
        disabled={planNext.pending}
        onClick={() => planNext.onPlan(after)}
      >
        {step.label}
      </button>
    );
  // Each href is built from opaque ids, which typed routes cannot check.
  return (
    step && (
      <Link href={step.href as Route} aria-label={step.name} className={NEXT_ACTION}>
        {step.label}
      </Link>
    )
  );
}
