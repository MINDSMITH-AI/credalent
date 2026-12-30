'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Accordion, Button, buttonClassName, Card } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { liveCoverage, othersOf, unratedCount } from '../domain/scorecard.ts';
import type { Ready } from './Scorecard.tsx';

/**
 * The right summary (AIV-P1-714, AIV-P1-715): what is covered and left, the score impact hidden while interviewing
 * (it is one choice away: it opens the review), the tools on demand and "Review scorecard". `tools` says which exist
 * for this member; nothing here reserves room for a tool that is not used.
 */
export function SummaryZone({
  view,
  audit,
  tools,
  onViewScore,
  onReview,
}: {
  view: Ready;
  audit: ReactNode;
  tools: { addLiveTask: (() => void) | null; transcript: (() => void) | null };
  onViewScore: () => void;
  onReview: () => void;
}) {
  const t = useTranslations();
  const others = othersOf(view.competencies);
  const cover = liveCoverage(view.draft, others);
  // The count the review and the submit ask use: one marked as not tested is not left to rate.
  const left = unratedCount(view.draft, others);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card>
        <section aria-labelledby="summary-title" className="flex flex-col gap-2">
          <h2 id="summary-title" className="font-display text-section text-text">
            {t('scorecard.summary.title')}
          </h2>
          <ul className="flex flex-col gap-1 text-body text-text">
            <li>{t('scorecard.live.questionsMarked', { marked: cover.marked, of: cover.questions })}</li>
            <li>{t('scorecard.live.coverage', { covered: cover.rated, of: cover.competencies })}</li>
            <li className="text-text-2">{t('scorecard.summary.left', { count: left })}</li>
          </ul>
        </section>
      </Card>
      {view.canEdit && (
        <Card>
          <section aria-labelledby="impact-title" className="flex flex-col gap-2">
            <h2 id="impact-title" className="font-display text-section text-text">
              {t('scorecard.summary.impact')}
            </h2>
            {/* Hidden while interviewing, so a number does not steer the questions (AIV-P1-714). */}
            <p className="text-meta text-text-2">{t('scorecard.summary.scoreHidden')}</p>
            <Button variant="secondary" className="self-start" onClick={onViewScore}>
              {t('scorecard.summary.viewScore')}
            </Button>
          </section>
        </Card>
      )}
      <Card>
        <section aria-labelledby="tools-title" className="flex flex-col gap-2">
          <h2 id="tools-title" className="font-display text-section text-text">
            {t('scorecard.tools.title')}
          </h2>
          <div className="flex flex-col items-start gap-1">
            {tools.addLiveTask && (
              <Button variant="ghost" onClick={tools.addLiveTask}>
                {t('scorecard.tools.addLiveTask')}
              </Button>
            )}
            {tools.transcript && (
              <Button variant="ghost" onClick={tools.transcript}>
                {t('scorecard.tools.transcript')}
              </Button>
            )}
            {/* The scoring guide's path is built from an opaque id, which typed routes cannot check. */}
            <Link href={`/app/jobs/${view.jobId}/rubric` as Route} className={buttonClassName('ghost')}>
              {t('scorecard.tools.guide')}
            </Link>
          </div>
          {audit && <Accordion title={t('scorecard.tools.audit')}>{audit}</Accordion>}
        </section>
      </Card>
      {view.canEdit && (
        <Button variant="secondary" onClick={onReview}>
          {t('scorecard.summary.review')}
        </Button>
      )}
    </div>
  );
}
