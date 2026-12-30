'use client';
// AIV-P1-551: one row of the pack's candidate list (was a card per member, AIV-P1-515). Visible on the row: the name
// linked to the profile, who added them, the strengths/risks/round chips, the interview results, the score "when added
// to the pack" with its range (ScoreWithUncertainty) and, where it differs, the current score with what changed it and
// the Observed marker, and the decision. The cited summary, Credalent's suggestion, "what you know" and the hiring
// owner's answer sit under "Why", collapsed by default. Deviations, each with its reason:
// - "Why" starts collapsed (it opened by default, AIV-P1-515): the row now carries what a decision is read from first
//   (score, its change, the interview results); the evidence stays one press away and cited (AGENTS.md 1.6);
// - the snapshot is never replaced: the current score is a second line with its change in points and its cause, as
//   AIV-P1-287 asked, now labelled in words rather than "31 now · 0 when added";
// - the score is the shared ScoreWithUncertainty bar, not the 112 px Ring, so a row stays short;
// - the hiring owner's answer ("Client said") stays under "Why", apart from the recruiter's own decision on the row.

import { useTranslations } from '@credalent/i18n/react';
import { Accordion, Avatar, CheckIcon, Chip, ClockIcon, ScoreWithUncertainty, ValueBasis } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { evidenceAnchor, profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { scorecardHref } from '@/features/interviews/domain/interviews.ts';
import type { PackPage, ScoreNow } from '../domain/pack.ts';
import { Needs, SummaryText } from './CardSummary.tsx';

type Member = PackPage['members'][number];

export function PackMember({
  jobId,
  member: m,
  decision,
  children,
}: {
  jobId: string;
  member: Member;
  /** The decision segments, read-only or to choose. */
  decision: ReactNode;
  /** What the recruiter knows and what the hiring owner answered, under "Why". */
  children: ReactNode;
}) {
  const t = useTranslations();
  const titleId = `member-${m.candidateId}`;
  const profile = profileHref(m.candidateId, jobId);
  const name = m.name ?? t('ranking.unnamed');
  const summary = m.summary.status === 'ready' ? m.summary.summary : null;
  const lastRound = m.scorecards.at(-1);
  const inLast = lastRound ? m.scorecards.filter((s) => s.round === lastRound.round).length : 0;
  return (
    <li>
      <section aria-labelledby={titleId}>
        <div className="grid gap-x-6 gap-y-4 px-6 py-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center gap-3">
              <Avatar name={m.name ?? ''} />
              <h3 id={titleId} className="min-w-0 text-card text-text">
                {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
                <Link href={profile as Route} className="underline-offset-2 hover:underline">
                  {name}
                </Link>
              </h3>
            </div>
            {m.added && (
              <span className="text-meta text-text-2">
                {t('decisionPack.addedBy', { name: m.added.by, date: m.added.at })}
              </span>
            )}
            {(summary || lastRound) && (
              <div className="flex flex-wrap gap-2">
                {summary && (
                  <>
                    <Chip tone="ok" icon={<CheckIcon className="size-3.5" />}>
                      {t('decisionPack.member.strengths', { count: summary.strengths.length })}
                    </Chip>
                    <Chip tone="warn" icon={<ClockIcon className="size-3.5" />}>
                      {t('decisionPack.member.risks', { count: summary.risks.length })}
                    </Chip>
                  </>
                )}
                {lastRound && (
                  <Chip tone="info">
                    {t('decisionPack.member.round', {
                      round: lastRound.roundName ?? t('interviews.roundNumber', { n: lastRound.round }),
                      count: inLast,
                    })}
                  </Chip>
                )}
              </div>
            )}
            <Interviews scorecards={m.scorecards} early={m.early} />
          </div>
          <SnapshotScore member={m} />
          <div className="min-w-0">{decision}</div>
        </div>
        <Accordion
          title={t('decisionPack.member.why')}
          meta={t('decisionPack.member.whyMeta', {
            round: m.scorecards.find((s) => s.round === 1)?.roundName ?? t('interviews.roundNumber', { n: 1 }),
          })}
          toggleLabel={t('decisionPack.member.showWhy', { name })}
        >
          {m.summary.status === 'ready' ? (
            <SummaryText
              summary={m.summary.summary}
              labels={{
                strengths: t('decisionPack.summary.strengths'),
                risks: t('decisionPack.summary.risks'),
                recommendation: t('decisionPack.summary.suggestion'),
              }}
              interviewers={m.scorecards.flatMap((s) =>
                s.recommendation
                  ? [
                      {
                        interviewId: s.interviewId,
                        text: t('decisionPack.summary.interviewer', {
                          round: s.roundName ?? t('interviews.roundNumber', { n: s.round }),
                          recommendation: t(`scorecard.recommendations.${s.recommendation}`, { round: s.round }),
                        }),
                      },
                    ]
                  : [],
              )}
              // A source opens its evidence item on the profile, by opaque id; the assessment's facts open the profile.
              hrefFor={(itemId) => (itemId ? `${profile}#${evidenceAnchor(itemId)}` : profile)}
            />
          ) : m.summary.status === 'preparing' ? (
            <output className="block text-body text-text-2">{t('decisionPack.summary.preparing')}</output>
          ) : (
            <>
              <p className="text-body text-text-2">{t('decisionPack.summary.unavailable')}</p>
              <Needs
                title={t('decisionPack.summary.strengths')}
                rows={m.summary.strengths}
                empty={t('decisionPack.preview.noStrengths')}
              />
            </>
          )}
          {children}
        </Accordion>
      </section>
    </li>
  );
}

/**
 * The score the member joined with, labelled as such, and the current one beside it when it differs (AIV-P1-287): its
 * change in points and what changed it. The snapshot stays the pack's record; the current one is observed now.
 */
function SnapshotScore({ member: m }: { member: Member }) {
  const t = useTranslations();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-meta text-text-2">
        {m.added ? t('decisionPack.snapshot.whenOn', { date: m.added.at }) : t('decisionPack.snapshot.when')}
      </span>
      <ScoreWithUncertainty
        compact
        backed={m.backedScore}
        upTo={m.upperBound}
        backedLabel={(backed) => t('score.backed', { backed })}
        captionLabel={(backed, upTo) => t('score.backedUpToCompact', { backed, upTo })}
        upToLabel={(upTo) => t('score.upToCompact', { upTo })}
        scaleLabel={(score) => t('score.ofHundred', { score })}
        unavailableLabel={t('score.unavailable')}
      />
      {m.now && <CurrentScore now={m.now} joined={m.backedScore} />}
    </div>
  );
}

function CurrentScore({ now, joined }: { now: ScoreNow; joined: number }) {
  const t = useTranslations('decisionPack.now');
  const tSnapshot = useTranslations('decisionPack.snapshot');
  const tRound = useTranslations('interviews');
  const cause =
    now.cause &&
    (now.cause.kind === 'interview'
      ? t('cause.interview', { round: now.cause.roundName ?? tRound('roundNumber', { n: now.cause.round }) })
      : t(`cause.${now.cause.kind}`));
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-text-2">
      <span className="font-bold text-text tabular-nums">
        {tSnapshot('current', {
          now: now.backedScore,
          change: now.backedScore > joined ? 'up' : 'down',
          points: Math.abs(now.backedScore - joined),
        })}
      </span>
      {cause && <span>{t('because', { cause })}</span>}
      <ValueBasis basis="observed" label={t('observed')} />
    </span>
  );
}

/**
 * The member's interview result (AIV-P1-287): per round, its submitted scorecards and who submitted each, linked to the
 * scorecard, with the interviewer's own recommendation when the reader may see it. Deviation: no overall rating, which
 * a scorecard does not have (it rates each competency).
 */
function Interviews({ scorecards, early }: { scorecards: Member['scorecards']; early: Member['early'] }) {
  const t = useTranslations('decisionPack.interviews');
  const tRound = useTranslations('interviews');
  const tRecommend = useTranslations('scorecard.recommendations');
  const rounds = [...new Set(scorecards.map((s) => s.round))];
  if (!rounds.length && !early.length) return <p className="text-meta text-text-2">{t('none')}</p>;
  return (
    <ul aria-label={t('label')} className="flex flex-col gap-1 text-meta text-text">
      {rounds.map((round) => {
        const inRound = scorecards.filter((s) => s.round === round);
        const name = inRound[0]?.roundName ?? tRound('roundNumber', { n: round });
        return (
          <li key={round}>
            {t('round', { round: name, count: inRound.length })}
            {inRound.map((s) => (
              // A separator before each interviewer, so a screen reader never runs the names together.
              <span key={s.interviewId}>
                {t('separator')}
                {/* scorecardHref builds the path from an opaque id, which typed routes cannot check. */}
                <Link href={scorecardHref(s.interviewId) as Route} className="underline underline-offset-2">
                  {s.by ?? t('unknown')}
                </Link>
                {s.recommendation &&
                  t('recommendation', {
                    recommendation: tRecommend(s.recommendation, { round: s.round }),
                  })}
              </span>
            ))}
          </li>
        );
      })}
      {early.map((e) => (
        <li key={`early-${e.round}`}>{t('early', { round: e.roundName ?? tRound('roundNumber', { n: e.round }) })}</li>
      ))}
    </ul>
  );
}
