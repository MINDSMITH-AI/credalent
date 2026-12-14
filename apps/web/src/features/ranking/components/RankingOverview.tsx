'use client';
// AIV-P1-510: the head of R-Ranking 5.1 (docs/01-design/artboards/R-Ranking.dc.html): the question and its lead, "Compare
// top 3" and the primary "Request evidence", the assistant strip and four Kpis. Deviations are listed on RankedList.

import { useTranslations } from '@credalent/i18n/react';
import { Agent, Button, CheckIcon, ClockIcon, Kpi, PeopleIcon, Tile, buttonClassName } from '@credalent/ui';
import { Gauge } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { readTally } from '@/features/evidence-profile/domain/cvStatus.ts';
import { rowName, type CandidateRow } from '../domain/ranking.ts';
import { assessedRows, backedShare, openClaims, scored, suggestionCounts, topPick } from '../domain/simple.ts';

const TOP = 3;
// The tools an agent calls for the same questions (the MCP connector, ADR-021).
export function RankingOverview({
  jobTitle,
  rows,
  compareTopHref,
  onRequestEvidence,
  asked,
  skills,
  primary = true,
  onAsk,
}: {
  jobTitle?: string | undefined;
  /** Every applicant still on the job, in rank order. */
  rows: CandidateRow[];
  compareTopHref: Route | null;
  /** Opens the evidence request preview, which sends nothing until confirmed; absent when there is nobody to ask or this member may not. */
  onRequestEvidence?: (() => void) | undefined;
  /** How many that preview asks. */
  asked: number;
  /** The approved rubric's competency count, read while nobody is scored yet (AIV-P1-277: never 0 while assessing). */
  skills?: number | undefined;
  /** False while a preview is open: its Confirm is then the view's one primary button. */
  primary?: boolean;
  /** Opens Ask Credalent with the question; absent for members who may not ask, who see no assistant strip. */
  onAsk?: ((question: string) => void) | undefined;
}) {
  const t = useTranslations('ranking');
  const titles = useTranslations('mcp.titles');
  const ranked = scored(rows);
  const counts = suggestionCounts(rows);
  const competencies = ranked[0]?.score.competencyCount ?? skills ?? 0;
  const share = backedShare(rows);
  const tile = { basis: 'observed' as const, basisLabel: t('observed'), notAvailableLabel: t('notYetAvailable') };
  const [first, second] = ranked.map((row) => rowName(row, t('unnamed'), t('nameNotRead')));
  // SAFETY: "ahead" only when the first is the top pick, strictly ahead on backed evidence; never on a tie (AIV-P1-277).
  const ahead = topPick(rows) !== null;
  const suggestions = [
    ...(ahead && first && second ? [{ id: 'ahead', label: t('board.agent.ahead', { first, second }) }] : []),
    { id: 'evidence', label: t('board.agent.evidence') },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          {/* The job header above holds the page's h1 (the job's title). */}
          <h2 className="text-title text-text">{t('board.title')}</h2>
          <p className="text-body text-text-2">
            {jobTitle ? t('board.lead', { job: jobTitle }) : t('board.leadNoJob')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {compareTopHref && (
            <Link
              href={compareTopHref}
              className={buttonClassName(primary && !onRequestEvidence ? 'primary' : 'secondary')}
            >
              {t('compareTop', { count: TOP })}
            </Link>
          )}
          {onRequestEvidence && (
            <Button
              variant={primary ? 'primary' : 'secondary'}
              // Named apart from the bulk bar's "Request evidence": who it asks (WCAG 2.4.6); the visible words lead it.
              aria-label={
                counts.moreEvidence > asked
                  ? t('board.requestFirstNeeded', { asked, total: counts.moreEvidence })
                  : t('board.requestNeeded', { total: asked })
              }
              onClick={onRequestEvidence}
            >
              {/* More than one preview takes: the button says it asks the first ones only (AIV-P1-277). */}
              {counts.moreEvidence > asked ? t('simple.requestFirst', { count: asked }) : t('bulk.request')}
            </Button>
          )}
        </div>
      </div>

      {onAsk && (
        <Agent
          prompt={t('board.agent.prompt')}
          suggestions={suggestions}
          onSelect={(id) => onAsk(suggestions.find((s) => s.id === id)?.label ?? '')}
          actions={[titles('get_ranking'), titles('choose_for_interview')]}
        />
      )}

      <section aria-label={t('simple.counts')} className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Kpi
          label={t('board.assessed')}
          // A CV with no evidence to score was assessed too (AIV-P1-325).
          value={String(assessedRows(rows).length)}
          unit={t('board.of', { total: rows.length })}
          detail={t('simple.analysedDetail', {
            skills: competencies,
            ...readTally(rows.map((row) => ({ read: row.score !== null || !!row.noEvidence, cv: row.cv?.state }))),
          })}
          icon={
            <Tile className="size-8.5">
              <PeopleIcon className="size-4" />
            </Tile>
          }
          {...tile}
        />
        <Kpi
          label={t('simple.ready')}
          value={String(counts.interview)}
          detail={t('simple.readyDetail')}
          icon={
            <Tile tone="ok" className="size-8.5">
              <CheckIcon />
            </Tile>
          }
          {...tile}
        />
        <Kpi
          label={t('board.openClaims')}
          value={String(openClaims(rows))}
          detail={t('board.openClaimsDetail')}
          icon={
            <Tile tone="warn" className="size-8.5">
              <ClockIcon className="size-4" />
            </Tile>
          }
          {...tile}
        />
        <Kpi
          label={t('board.sure')}
          value={share === null ? null : String(share)}
          unit={t('board.backedUnit')}
          detail={t('board.sureDetail')}
          icon={
            <Tile className="size-8.5">
              <Gauge aria-hidden="true" className="size-4" />
            </Tile>
          }
          {...tile}
        />
      </section>
    </div>
  );
}
