'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { formatScore, scoreOf } from '@/features/ranking/domain/score.ts';
import { Breadcrumb, Button, CheckIcon, PageHeader, ValueBasis } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { Trail } from '@/features/interviews/domain/origin.ts';
import type { Ready } from './Scorecard.tsx';
import { trailItems } from './trailItems.tsx';

const tick = <CheckIcon className="size-3.5 flex-none" />;

/**
 * The compact header (AIV-P1-714): candidate, job link, round, time with its zone, interviewer, status, save status,
 * "Save and close" and the video interview button (video rounds only), with the rounds as one quiet line under it.
 */
export function ScorecardHeader({
  view,
  trail,
  submitted,
  liveHref,
  leaveBlocked,
}: {
  view: Ready;
  trail: Trail;
  submitted: boolean;
  liveHref: string | undefined;
  leaveBlocked: boolean;
}) {
  const t = useTranslations();
  const timeZone = useTimeZone();
  const name = view.candidate ?? t('interviews.unnamed');
  const round = view.roundName ?? t('interviews.roundNumber', { n: view.round });
  const at = view.scheduledAt && new Date(view.scheduledAt);
  const dot = <span aria-hidden="true">{' · '}</span>;
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb.label')}
            items={[
              ...trailItems(trail, {
                jobs: t('shell.nav.jobs'),
                interviews: t('shell.nav.interviews'),
                candidates: t('shell.nav.candidates'),
                job: view.job,
                candidate: name,
              }),
              t('scorecard.crumb', { round }),
            ]}
          />
        }
        title={t('scorecard.title', { name, round })}
        description={
          <>
            {/* jobHref is built from an opaque id, which typed routes cannot check. */}
            <Link href={`/app/jobs/${view.jobId}/candidates` as Route} className="underline underline-offset-2">
              {view.job}
            </Link>
            {dot}
            {at
              ? t(view.today ? 'interviews.when.today' : 'interviews.when.at', { at, zone: zoneLabel(timeZone) })
              : t('interviews.when.none')}
            {dot}
            {view.interviewer === null
              ? t('scorecard.interviewerYou')
              : t('scorecard.interviewer', { name: view.interviewer })}
            {dot}
            {t('scorecard.status.label', { status: t(`scorecard.status.${submitted ? 'submitted' : 'open'}`) })}
          </>
        }
        actions={
          view.canEdit && (
            <div className="flex flex-wrap items-center gap-3">
              {/* Stays mounted so the change of its text is announced. */}
              <output className="text-meta text-text-2">
                {view.saving === 'idle' ? '' : t(`scorecard.${view.saving}`)}
              </output>
              {liveHref && !submitted && (
                // A button, not a link: the live page reads the draft, so it is saved first.
                <Button
                  variant="secondary"
                  disabled={view.saving === 'saving' || leaveBlocked}
                  onClick={() => view.onSaveAndGo(liveHref)}
                >
                  {/* Credalent is never told a call started (it runs in their meeting software), so it never "resumes". */}
                  {/* With no meeting link there is no video to promise (AIV-P1-784). */}
                  {t(view.meetingTool || view.meetingUrl ? 'scorecard.startLive' : 'scorecard.openLive')}
                </Button>
              )}
              <Button disabled={view.saving === 'saving' || leaveBlocked} onClick={view.onSaveAndClose}>
                {t('scorecard.saveAndClose')}
              </Button>
            </div>
          )
        }
      />
      <Rounds view={view} submitted={submitted} />
    </>
  );
}

function Rounds({ view, submitted }: { view: Ready; submitted: boolean }) {
  const t = useTranslations();
  // A quiet line, not four cards: the rounds never imply that one follows the other by itself (AIV-P1-714).
  const step = 'flex items-center gap-2 rounded-full border px-3 py-2';
  const dot = 'grid size-5 flex-none place-items-center rounded-full';
  const current = view.round - 1;
  // A plan never drops a round with interviews, but one planned before plans existed may sit past a shorter plan.
  const plan = view.plan.length >= view.round ? view.plan : [...view.plan, view.roundName];
  return (
    <ol aria-label={t('scorecard.rounds')} className="flex flex-wrap gap-2">
      <li className={`${step} border-border bg-surface`}>
        <span className={`${dot} ${view.assessed ? 'bg-action text-on-action' : 'border border-border-strong'}`}>
          {view.assessed && tick}
        </span>
        <span className="flex flex-col">
          <span className="font-bold text-text">{t('scorecard.assessed')}</span>
          <span className="flex flex-wrap items-center gap-2 text-meta text-text-2">
            {view.assessed
              ? submitted
                ? t('scorecard.assessedOn', {
                    at: new Date(view.assessed.at),
                    // One notation (AIV-P1-328): "68 of 100 backed by evidence · up to 84 if claims hold".
                    score: formatScore(t, scoreOf(view.assessed)).caption,
                  })
                : // No number while interviewing: it would steer the questions (AIV-P1-714); the review has it.
                  t('scorecard.assessedAt', { at: new Date(view.assessed.at) })
              : t('scorecard.notAssessedYet')}
            {view.assessed ? (
              <ValueBasis basis="observed" label={t('ranking.observed')} />
            ) : (
              <ValueBasis basis="not-available" label={t('ranking.notYetAvailable')} />
            )}
          </span>
        </span>
      </li>
      {plan.map((name, i) => {
        // This interview's round, once its scorecard is in, is done for this candidate (AIV-P1-279).
        // An earlier round is done once its interview is in (AIV-P1-787).
        const finished = view.doneRounds?.includes(i + 1) ?? false;
        const done = i === current ? submitted : finished;
        return (
          <li
            key={i}
            aria-current={i === current ? 'step' : undefined}
            className={`${step} ${i === current ? 'border-action bg-surface-subtle' : 'border-border bg-surface'}`}
          >
            <span className={`${dot} ${done ? 'bg-action text-on-action' : 'border border-border-strong'}`}>
              {done && tick}
            </span>
            <span className="flex flex-col">
              <span className="font-bold text-text">{name ?? t('interviews.roundNumber', { n: i + 1 })}</span>
              <span className="text-meta text-text-2">
                {t(
                  done
                    ? i === current
                      ? 'scorecard.roundDone'
                      : 'scorecard.roundComplete'
                    : i === current
                      ? 'scorecard.current'
                      : i < current
                        ? 'scorecard.earlier'
                        : 'scorecard.later',
                )}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
