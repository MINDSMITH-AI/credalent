'use client';

import { useTranslations, zoneLabel, useTimeZone } from '@credalent/i18n/react';
import { notAssessed, RECOMMENDATIONS, type Recommendation, type ScorecardDraft } from '@credalent/interviews';
import {
  ButtonRow,
  Button,
  buttonClassName,
  Card,
  PreviewConfirmCard,
  RadioGroup,
  ScoreWithUncertainty,
  SuccessBanner,
  ValueBasis,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Trail } from '@/features/interviews/domain/origin.ts';
import { formatScore, type ScoreFigures } from '@/features/ranking/domain/score.ts';
import { othersOf, unratedCount } from '../domain/scorecard.ts';
import { ErrorSummary } from './ErrorSummary.tsx';
import type { Ready } from './Scorecard.tsx';

/** Questions with words, in the round's own competencies: asked and answered, and the rest (AIV-P1-716). */
export const questionsReview = (draft: ScorecardDraft, others: ReadonlySet<string>) => {
  const all = draft.competencies
    .filter((c) => !others.has(c.competencyId))
    .flatMap((c) => c.questions.filter((q) => q.text));
  const covered = all.filter((q) => q.mark === 'answered').length;
  return { covered, of: all.length, left: all.length - covered };
};

/** One bar and its words, the shared notation (AIV-P1-328). */
function ScoreLine({ label, score, basis }: { label: string; score: ScoreFigures; basis: ReactNode }) {
  const t = useTranslations();
  const text = formatScore(t, score);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-meta font-bold text-text">{label}</span>
      <ScoreWithUncertainty
        backed={score.backed}
        upTo={score.upTo}
        backedLabel={() => text.caption}
        captionLabel={() => text.caption}
        upToLabel={() => text.upTo ?? ''}
        unavailableLabel={t('score.unavailable')}
      />
      {basis}
    </div>
  );
}

/**
 * "Review and submit" (AIV-P1-716): the whole scorecard in one place before it is sent: what was assessed, covered and
 * left, the current and proposed backed score, the gaps and warnings, the recommendation and "Submit scorecard". Only
 * the confirmation card's Confirm submits (AGENTS.md 1.5); submitting moves no stage, whatever the recommendation.
 */
export function ReviewStage({
  view,
  trail,
  submitted,
  done,
  proposed,
  effect,
  confirmBody,
  quietSubmit,
  onEdit,
  planNext,
  planNextOutcome,
}: {
  view: Ready;
  trail: Trail;
  submitted: boolean;
  /** Just submitted here, announced. */
  done: boolean;
  /** The score the preview says submitting gives; null until a preview is ready. */
  proposed: ScoreFigures | null;
  effect: ReactNode;
  confirmBody: ReactNode;
  quietSubmit: boolean;
  onEdit: (competencyId: string) => void;
  /** "Plan Round 2" once submitted, when it is offered (AIV-P1-784), and what planning it did. */
  planNext?: ReactNode;
  planNextOutcome?: ReactNode;
}) {
  const t = useTranslations();
  const timeZone = useTimeZone();
  const name = view.candidate ?? t('interviews.unnamed');
  const round = view.roundName ?? t('interviews.roundNumber', { n: view.round });
  const others = othersOf(view.competencies);
  const own = view.competencies.filter((c) => !c.other);
  const rows = own.flatMap((c) => {
    const d = view.draft.competencies.find((x) => x.competencyId === c.competencyId);
    return d ? [{ c, d }] : [];
  });
  const rated = rows.filter(({ d }) => d.rating && !notAssessed(d));
  const unrated = unratedCount(view.draft, others);
  const firstUnrated = rows.find(({ d }) => !d.rating && !notAssessed(d));
  const gaps = rows.filter(({ c }) => !c.evidence || c.evidence.claimOnly || c.evidence.items.length === 0);
  const q = questionsReview(view.draft, others);
  const ranking = (
    // rankingHref builds the path from an opaque id, which typed routes cannot check.
    <Link href={view.rankingHref as Route} className="underline underline-offset-2">
      {t('scorecard.seeRanking')}
    </Link>
  );
  const edit = (id: string, label: string) => (
    <Button variant="ghost" aria-label={t('scorecard.review.editFor', { name: label })} onClick={() => onEdit(id)}>
      {t('scorecard.review.edit')}
    </Button>
  );
  return (
    <section aria-labelledby="review-title" className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="review-title" className="font-display text-section text-text">
          {t('scorecard.tabs.review')}
        </h2>
        <p className="text-body text-text-2">{t('scorecard.review.about', { name, job: view.job, round })}</p>
      </div>
      <Card>
        <div className="flex flex-col gap-2">
          <p className="text-body text-text">
            {t('scorecard.review.assessed', { rated: rated.length, of: rows.length })}
          </p>
          <p className="text-body text-text">{t('scorecard.review.questions', q)}</p>
          {/* Thin evidence is a gap to close, never a reason to reject (AGENTS.md 1.6). */}
          {gaps.length > 0 && (
            <p className="text-meta text-text-2">
              {t('scorecard.review.gaps', { count: gaps.length, names: gaps.map(({ c }) => c.name).join(', ') })}
            </p>
          )}
          {unrated > 0 && firstUnrated && (
            <output className="flex flex-wrap items-center gap-2 text-body font-bold text-text">
              {t('scorecard.review.unrated', { count: unrated })}
              {view.canEdit && !submitted && edit(firstUnrated.c.competencyId, firstUnrated.c.name)}
            </output>
          )}
        </div>
      </Card>
      <Card>
        <ul aria-label={t('scorecard.review.observations')} className="flex flex-col gap-3">
          {rows.map(({ c, d }) => (
            <li key={c.competencyId} className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-bold text-text">{c.name}</span>
                <span className="text-meta text-text-2">
                  {notAssessed(d)
                    ? t('scorecard.notAssessed')
                    : d.rating
                      ? t(`scorecard.ratings.${d.rating}`)
                      : t('scorecard.list.open')}
                </span>
                {d.note && <span className="text-body text-text">{d.note}</span>}
              </div>
              {view.canEdit && !submitted && edit(c.competencyId, c.name)}
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <div className="flex flex-col gap-3">
          <h3 className="font-display text-section text-text">{t('scorecard.review.scoreTitle')}</h3>
          {view.assessed ? (
            <ScoreLine
              label={t('scorecard.effect.now')}
              score={{ backed: view.assessed.backedScore, upTo: view.assessed.upperBound }}
              basis={<ValueBasis basis="observed" label={t('ranking.observed')} />}
            />
          ) : (
            <ValueBasis basis="not-available" label={t('ranking.notYetAvailable')} />
          )}
          {proposed && (
            <ScoreLine
              label={t('scorecard.effect.after')}
              score={proposed}
              basis={<ValueBasis basis="projection" label={t('insights.basis.projection')} />}
            />
          )}
        </div>
      </Card>
      {view.canEdit && effect}
      <Card>
        <section aria-labelledby="recommendation-title" className="flex flex-col gap-3">
          <h3 id="recommendation-title" className="font-display text-section text-text">
            {t('scorecard.recommendation')}
          </h3>
          <RadioGroup
            legend={t('scorecard.recommendationGroup')}
            options={RECOMMENDATIONS.map((value) => ({
              value,
              label: t(`scorecard.recommendations.${value}`, { round: view.round }),
            }))}
            value={view.draft.recommendation ?? ''}
            onValueChange={(value) => view.onRecommend(value as Recommendation)}
            disabled={!view.canEdit}
          />
          {view.canEdit && (
            <>
              {/* A person records the outcome; submitting is audited and moves no stage (AGENTS.md 1.5). */}
              <p className="text-meta text-text-2">{t('scorecard.yourCall')}</p>
              <p className="text-body text-text">{t('scorecard.review.what')}</p>
              <div>
                <Button
                  variant={quietSubmit || view.confirming ? 'secondary' : 'primary'}
                  // Stays enabled while the card is open: it is where Escape returns focus (WCAG 2.4.3).
                  id="submit-scorecard"
                  // Never for a running autosave: a press then was lost; the submit saves the draft first (AIV-P1-801).
                  disabled={view.outcome === 'submitting' || submitted || view.previewBlock !== null}
                  {...(view.previewBlock && { 'aria-describedby': 'submit-waits' })}
                  onClick={view.onSubmit}
                >
                  {t('scorecard.submit')}
                </Button>
              </div>
              {view.blocked && (
                <p role="alert" className="text-body font-normal text-text">
                  {t('scorecard.rateOrMark')}
                </p>
              )}
              {view.early && (
                // Nothing is submitted until "Submit now": the interview has not happened yet (AIV-P1-487).
                <div role="alert" className="flex flex-col gap-3 rounded-control border border-border-strong p-3">
                  <p className="text-body font-normal text-text">
                    {t('scorecard.early.ask', { at: new Date(view.early), zone: zoneLabel(timeZone) })}
                  </p>
                  <ButtonRow
                    cancel={
                      <Button variant="secondary" onClick={view.onNotYet}>
                        {t('scorecard.early.notYet')}
                      </Button>
                    }
                    main={
                      <Button variant="ghost" onClick={view.onSubmitNow}>
                        {t('scorecard.early.submitNow')}
                      </Button>
                    }
                  />
                </div>
              )}
              {view.unrated && (
                // Nothing is submitted until "Submit anyway": an unrated competency stays a gap (AIV-P1-172).
                <div role="alert" className="flex flex-col gap-3 rounded-control border border-border-strong p-3">
                  <p className="text-body font-normal text-text">
                    {t('scorecard.unrated.ask', {
                      count: view.unrated.count,
                      of: view.unrated.of,
                      missing: view.unrated.noRecommendation ? 'recommendation' : 'none',
                    })}
                  </p>
                  <ButtonRow
                    cancel={
                      <Button variant="secondary" onClick={view.onRateThem}>
                        {t(view.unrated.count > 0 ? 'scorecard.unrated.rateThem' : 'scorecard.unrated.goBack')}
                      </Button>
                    }
                    main={
                      <Button variant="ghost" onClick={view.onSubmitAnyway}>
                        {t('scorecard.unrated.submitAnyway')}
                      </Button>
                    }
                  />
                </div>
              )}
              {/* The preview of what this adds, in the shared dialog; only its Confirm sends anything (AGENTS.md 1.5, AIV-P1-387). */}
              <PreviewConfirmCard
                open={view.confirming}
                onOpenChange={() => {}}
                closeLabel={t('scorecard.confirm.close')}
                title={t('scorecard.confirm.title')}
                confirmLabel={t('scorecard.confirm.confirm')}
                pendingLabel={t('scorecard.confirm.pending')}
                cancelLabel={t('scorecard.confirm.cancel')}
                errorMessage={t('scorecard.confirm.failed')}
                consequence={t('scorecard.confirm.consequence')}
                onConfirm={view.onConfirm}
                onCancel={view.onCancelConfirm}
                onCloseAutoFocus={(event) => {
                  // "Submit anyway" is gone by now, so focus goes back to Submit.
                  event.preventDefault();
                  document.getElementById('submit-scorecard')?.focus();
                }}
              >
                <div className="flex flex-col gap-3">
                  <span className="font-bold">{t('scorecard.confirm.adds')}</span>
                  {confirmBody}
                  {proposed && (
                    <ScoreLine
                      label={t('scorecard.effect.after')}
                      score={proposed}
                      basis={<ValueBasis basis="projection" label={t('insights.basis.projection')} />}
                    />
                  )}
                  <div className="flex flex-col gap-1">
                    <span className="font-bold">{t('scorecard.recommendation')}</span>
                    <span>
                      {view.draft.recommendation
                        ? t(`scorecard.recommendations.${view.draft.recommendation}`, { round: view.round })
                        : t('scorecard.confirm.noRecommendation')}
                    </span>
                  </div>
                </div>
              </PreviewConfirmCard>
              {view.previewBlock && (
                <p id="submit-waits" className="text-meta text-text">
                  {t(`scorecard.waits.${view.previewBlock}`)}
                </p>
              )}
            </>
          )}
          {/* Both stay mounted, outside the editable state the submit ends, so a result is announced. */}
          <output className="text-body font-normal text-text">
            {view.outcome && !done && t(`scorecard.outcome.${view.outcome}`, { name, count: view.noNote.length })}
          </output>
          {view.outcome === 'incomplete' && view.noNote.length > 0 && <ErrorSummary view={view} onFix={onEdit} />}
          <SuccessBanner>
            {done && view.outcome && (
              <>
                {t(`scorecard.outcome.${view.outcome}`, { name })} {ranking}
              </>
            )}
          </SuccessBanner>
          {view.submitted && !done && <div className="text-body">{ranking}</div>}
          {/* Nothing advanced, rejected or scheduled by itself: the next step is the person's (AGENTS.md 1.5). */}
          {submitted && (
            <div className="flex flex-wrap gap-2">
              {planNext}
              <Link href={trail.back as Route} className={buttonClassName('secondary')}>
                {t(`scorecard.review.back.${trail.nav}`, { job: view.job, name })}
              </Link>
              <Link href={view.rankingHref as Route} className={buttonClassName('secondary')}>
                {t('scorecard.review.openRanking')}
              </Link>
            </div>
          )}
          {/* An interviewer plans no rounds: say who does, so the recommendation is not a dead end (AIV-P1-784). */}
          {submitted && !view.mayPlan && view.draft.recommendation === 'shortlist' && view.plan.length > view.round && (
            <p className="text-meta text-text-2">
              {t('scorecard.review.planner', {
                round: view.plan[view.round] ?? t('interviews.roundNumber', { n: view.round + 1 }),
              })}
            </p>
          )}
          {planNextOutcome}
        </section>
      </Card>
    </section>
  );
}
