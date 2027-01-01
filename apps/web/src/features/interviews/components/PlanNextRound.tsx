'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { NextRoundOffer, PlanNextView } from '../domain/interviews.ts';

/** "Plan Round 2" after a recommended round (AIV-P1-784): it plans the round, contacts nobody and moves no stage. */
export function PlanNextRound({
  offer,
  view,
  variant = 'secondary',
}: {
  offer: NextRoundOffer;
  view: PlanNextView;
  variant?: 'primary' | 'secondary';
}) {
  const t = useTranslations('interviews');
  return (
    <Button variant={variant} disabled={view.pending} onClick={() => view.onPlan(offer.interviewId)}>
      {t('planNext', { round: offer.name ?? t('roundNumber', { n: offer.round }) })}
    </Button>
  );
}

/** What planning it did, announced, with the way to give it a time. Stays mounted. */
export function PlanNextOutcomeLine({ view, jobId }: { view: PlanNextView; jobId: string }) {
  const t = useTranslations('interviews');
  return (
    <output className="text-body text-text">
      {view.outcome && (
        <>
          {t(`planNextOutcome.${view.outcome}`)}{' '}
          {(view.outcome === 'planned' || view.outcome === 'next_round_planned') && (
            // Built from an opaque id, which typed routes cannot check.
            <Link href={`/app/jobs/${jobId}/interviews` as Route} className="underline underline-offset-2">
              {t('scheduleIt')}
            </Link>
          )}
        </>
      )}
    </output>
  );
}

/** Why a round could not be planned from a list, announced; a planned one opens Interviews instead (AIV-P1-799). */
export function PlanNextProblem({ view }: { view: PlanNextView }) {
  const t = useTranslations('interviews');
  const { outcome } = view;
  const planned = outcome === 'planned' || outcome === 'next_round_planned';
  return <output className="text-body text-text">{outcome && !planned && t(`planNextOutcome.${outcome}`)}</output>;
}
