'use client';
// The ranking's compact summary (ranking redesign, owner-approved 15 Dec 2026), replacing R-Ranking 5.1's head and its
// four Kpi cards (docs/01-design/artboards/R-Ranking.dc.html). Deviations:
// - the h2 is a headline read from the real state, not the artboard's fixed question: "No candidate has an
//   evidence-backed lead" while every backed score is 0 (with the "Not verified" tag, and the reason: unverified CV
//   claims count zero, so a larger claim is no stronger candidate, AGENTS.md 1.6), "{name} leads on backed evidence" only
//   for a top pick strictly ahead, "Tied at the top on backed evidence" on a tie, "No one is assessed yet" before;
// - the four figures are one row of plain figures (a phone: two by two), not icon cards; they state their basis once,
//   "Observed" (AGENTS.md 1.7), and the backed share reads "Not yet available" with nobody scored;
// - the order line and "How this is ordered" (AIV-P1-255) moved here from above the table;
// - the primary "Request evidence" asks the selected candidates when any are ticked (up to 10, else disabled with its
//   reason), otherwise those whose suggestion is "Needs evidence" (AIV-P1-510); it only opens the shared preview:
//   nothing is sent until a person confirms (AGENTS.md 1.5). "Compare top 3" is secondary beside it, or the primary
//   when there is nobody to ask; while another preview is open its Confirm is the view's one primary (AIV-P1-332);
// - the assistant strip stays under the summary for members who may ask, as on the artboard.

import { useTranslations } from '@credalent/i18n/react';
import { Agent, Button, Card, NotAvailable, PageHeader, StatusBadge, ValueBasis, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { readTally } from '@/features/evidence-profile/domain/cvStatus.ts';
import { claimsBandOf } from '../domain/order.ts';
import { rowName, type CandidateRow } from '../domain/ranking.ts';
import { headline } from '../domain/review.ts';
import { MAX_REQUEST } from '../domain/selection.ts';
import { backedShare, openClaims, scored, suggestionCounts, topPick } from '../domain/simple.ts';

const TOP = 3;

/** The head's "Request evidence": for the ticked rows, or else for those who need evidence. Absent: not offered. */
export type SummaryRequest =
  { kind: 'selected'; count: number; onOpen: () => void } | { kind: 'needed'; asked: number; onOpen: () => void };

export function RankingSummary({
  rows,
  compareTopHref,
  request,
  skills,
  primary = true,
  onAsk,
  calibrate,
}: {
  /** Every applicant still on the job, in rank order. */
  rows: CandidateRow[];
  compareTopHref: Route | null;
  request?: SummaryRequest | undefined;
  /** The approved rubric's competency count, read while nobody is scored yet (AIV-P1-277: never 0 while assessing). */
  skills?: number | undefined;
  /** False while a preview is open: its Confirm is then the view's one primary button. */
  primary?: boolean;
  /** Opens Ask Credalent with the question; absent for members who may not ask, who see no assistant strip. */
  onAsk?: ((question: string) => void) | undefined;
  /** "Calibrate with AI", a secondary button in this step's actions (AIV-P1-694); absent for members who may not. */
  calibrate?: ReactNode;
}) {
  const t = useTranslations('ranking');
  const titles = useTranslations('mcp.titles');
  const ranked = scored(rows);
  const counts = suggestionCounts(rows);
  const competencies = ranked[0]?.score.competencyCount ?? skills ?? 0;
  // One tally for the figure and its line, so an unreadable CV is counted in neither (AIV-P1-776).
  const tally = readTally(rows.map((row) => ({ read: row.score !== null || !!row.noEvidence, cv: row.cv?.state })));
  const share = backedShare(rows);
  const state = headline(rows);
  const band = claimsBandOf(rows);
  const [first, second] = ranked.map((row) => rowName(row, t('unnamed'), t('nameNotRead')));
  // SAFETY: "ahead" only when the first is the top pick, strictly ahead on backed evidence; never on a tie (AIV-P1-277).
  const ahead = topPick(rows) !== null;
  const suggestions = [
    ...(ahead && first && second ? [{ id: 'ahead', label: t('board.agent.ahead', { first, second }) }] : []),
    { id: 'evidence', label: t('board.agent.evidence') },
  ];
  const tooMany = request?.kind === 'selected' && request.count > MAX_REQUEST;

  return (
    <div className="flex flex-col gap-4">
      <Card as="section" aria-labelledby="ranking-summary" contentClassName="flex flex-col gap-4">
        <PageHeader
          step
          actionsTop
          title={
            <span id="ranking-summary" className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {state === 'claimsOnly' && <StatusBadge status="informational" label={t('allZero.tag')} />}
              {state === 'lead' && first ? t('summary.headline.lead', { name: first }) : t(`summary.headline.${state}`)}
            </span>
          }
          description={
            <div className="flex max-w-[80ch] flex-wrap items-center gap-x-3">
              <p className="text-body text-text-2">{t(`summary.explain.${state}`)}</p>
              {state !== 'none' && <ValueBasis basis="observed" label={t('observed')} />}
              {state !== 'none' && (
                // Its state is in neither the URL nor browser storage; the detail is one keystroke away (AIV-P1-255).
                <details className="open:basis-full">
                  <summary className="w-fit cursor-pointer rounded-xs py-2 text-text underline underline-offset-2">
                    {t('howOrdered')}
                  </summary>
                  <div className="flex flex-col gap-2 pb-1 text-meta leading-6">
                    {state === 'claimsOnly' && band && <p>{t('allZero.order', { width: band.width })}</p>}
                    {band && (
                      // Inline, not flex: a flex row puts the marker alone on a line above this long rule.
                      <p>
                        <ValueBasis basis="observed" label={t('observed')} />{' '}
                        {t('bands.rule', { width: band.width, date: band.measured })}
                      </p>
                    )}
                    <p>{t('basis')}</p>
                  </div>
                </details>
              )}
            </div>
          }
          actions={
            <>
              {calibrate}
              {compareTopHref && (
                <Link href={compareTopHref} className={buttonClassName(primary && !request ? 'primary' : 'secondary')}>
                  {t('compareTop', { count: TOP })}
                </Link>
              )}
              {request && (
                <Button
                  variant={primary ? 'primary' : 'secondary'}
                  disabled={tooMany}
                  // Named apart from the bulk bar's "Request evidence": who it asks (WCAG 2.4.6); the visible words lead it.
                  aria-label={
                    request.kind === 'selected'
                      ? tooMany
                        ? t('bulk.requestTooMany', { max: MAX_REQUEST })
                        : t('summary.requestSelectedFor', { count: request.count })
                      : counts.moreEvidence > request.asked
                        ? t('board.requestFirstNeeded', { asked: request.asked, total: counts.moreEvidence })
                        : t('board.requestNeeded', { total: request.asked })
                  }
                  onClick={request.onOpen}
                >
                  {request.kind === 'selected'
                    ? tooMany
                      ? t('bulk.requestTooMany', { max: MAX_REQUEST })
                      : t('summary.requestSelected', { count: request.count })
                    : // More than one preview takes: the button says it asks the first ones only (AIV-P1-277).
                      counts.moreEvidence > request.asked
                      ? t('simple.requestFirst', { count: request.asked })
                      : t('bulk.request')}
                </Button>
              )}
            </>
          }
        />
        <section aria-label={t('simple.counts')} className="flex flex-col gap-2 border-t border-border pt-4">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
            <Figure
              label={t('board.assessed')}
              value={t('summary.ofTotal', { count: tally.count, total: rows.length })}
            >
              {t('simple.analysedDetail', { skills: competencies, ...tally })}
            </Figure>
            <Figure label={t('simple.ready')} value={String(counts.interview)}>
              {t('simple.readyDetail')}
            </Figure>
            <Figure label={t('board.openClaims')} value={String(openClaims(rows))}>
              {t('board.openClaimsDetail')}
            </Figure>
            <Figure
              label={t('summary.backed')}
              value={
                share === null ? <NotAvailable label={t('notYetAvailable')} /> : t('summary.percent', { value: share })
              }
            >
              {t('board.sureDetail')}
            </Figure>
          </dl>
          <p className="text-meta text-text-2">
            <ValueBasis basis="observed" label={t('observed')} />
          </p>
        </section>
      </Card>
      {onAsk && (
        <Agent
          prompt={t('board.agent.prompt')}
          suggestions={suggestions}
          onSelect={(id) => onAsk(suggestions.find((s) => s.id === id)?.label ?? '')}
          actions={[titles('get_ranking'), titles('choose_for_interview')]}
        />
      )}
    </div>
  );
}

function Figure({ label, value, children }: { label: string; value: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-meta text-text-2">{label}</dt>
      <dd className="text-stat text-text tabular-nums">{value}</dd>
      <dd className="text-meta text-text-3">{children}</dd>
    </div>
  );
}
