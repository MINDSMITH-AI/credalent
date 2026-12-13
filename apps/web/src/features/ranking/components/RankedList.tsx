'use client';
// AIV-P1-510: "Ranked candidates" of R-Ranking 5.1 (docs/01-design/artboards/R-Ranking.dc.html), with the page head in
// RankingOverview. Simple mode's decisions stay (DESIGN.md "Simple mode", owner 5 Dec 2026). Deviations:
// - the job header above holds the page's h1 (the job title), so "Who is ahead, and how sure are we?" is an h2, and its
//   lead names the job without the artboard's department; the artboard's own nav, topbar and search are the shell's;
// - "Compare top 3" is offered once someone has a backed score (AIV-P1-277); "Request evidence" opens the shared
//   request preview for those whose suggestion is "Needs more evidence", up to 10 (MAX_REQUEST), and is left out when
//   nobody needs it or the member may not ask; with it absent "Compare top 3" is the primary;
// - the assistant strip's suggestions open Ask Credalent with the question (useAskAssistant), and members who may not
//   ask see no strip; "Why is A ahead of B?" names the first two scored, left out on a tie; the tools are the
//   connector's get_ranking and choose_for_interview;
// - the Kpis: "Candidates assessed" keeps the read tally line (AIV-P1-468); "Open claims" counts competencies claimed
//   above their proven level; "How sure are we" is the backed share of the combined "up to" and says "Not yet
//   available" with nobody scored (AGENTS.md 1.7); it has no tile, as no icon in @credalent/ui means "certainty";
// - each row's score is the shared Ring (the backed score solid, the claims dotted, its name "68 of 100 backed by
//   evidence · up to 84 if claims hold"), not the artboard's number and bar; a claims-only row's ring runs to its band's
//   top and its name states the band, never an exact "up to" its order contradicts (AIV-P1-277);
// - no "Meets N of 6 needs" dots: "Meets N of M" is in words under the name, and the dots would repeat it;
// - the rank marker reads "Tied #2–3" or "Claims only" on a claims-only row (AIV-P1-277); the top pick is marked only
//   when strictly ahead, with the words "#1 · Top pick" and an ink outline, not the artboard's filled rank (Simple mode);
// - "Why is A ahead of B?" is asked only when A is the top pick, strictly ahead on backed evidence (AIV-P1-277);
// - the status chip is the suggestion (ReviewBadge, icon and word): "Interview", "Verify first", "Maybe" or
//   "Needs evidence", not "Ready to interview"; someone assessed with nothing to score is listed after the scored
//   with "Needs evidence" and no ring (AIV-P1-325);
// - in the detail, each competency is the shared NeedLevelBar on its 0–5 levels (proven solid, claimed hatched, the
//   need ticked), not a 0–100 bar: Credalent scores competencies in levels;
// - "Strongest evidence" is the row's cited reason line (the competency, its level and a link to the cited item on the
//   profile), not a quote under the highlight with a source line: the ranking does not load evidence text (a later
//   ticket if the owner wants quotes here); a claim says it counts 0;
// - the artboard's "Choose for interview" reads "Invite to interview" (the copy lint, AIV-P1-352), is secondary (one
//   primary per view, DESIGN.md) and opens the shared choose preview: nothing changes until a person confirms; it is
//   offered only to members the server allows;
// - "Show competencies" in a table row's menu opens that row here; filters, selection, bulk actions, duplicates, CV
//   status and removal stay in the full table below, which the artboard does not draw;
// - no one is assessed yet: the shared Empty, with "Bring in candidates" linking the job's Add CVs page;
// - the StageChart card ("Who is ahead at each stage", AIV-P1-035) stays between the list and the table, which the
//   artboard does not draw: it is the only view of who is ahead per interview stage;
// - a row whose reason is a claim heads it "Nothing backed yet", never "Strongest evidence" (AGENTS.md 1.6);
// - the rank marker is the shared Chip (neutral; the top pick in its ink tone), not the artboard's 32 px disc, so
//   "Tied #2–3" fits; the avatar's initials are first and last, as the stage chart draws them.

import { useTranslations } from '@credalent/i18n/react';
import { Accordion, Button, Card, Chip, Empty, NeedLevelBar, Ring, Tile, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { rankedRowId, rowName, type CandidateRow } from '../domain/ranking.ts';
import { formatScore, scoreOf } from '../domain/score.ts';
import { assessedRows, topPick } from '../domain/simple.ts';
import { chartInitials } from '../domain/stageChart.ts';
import { RankWords, ReasonLine, SuggestionBadge } from './RankingTable.tsx';

export function RankedList({
  jobId,
  rows,
  openId,
  onOpenChange,
  onChoose,
}: {
  jobId: string;
  /** Every applicant still on the job, in rank order. */
  rows: CandidateRow[];
  /** The person whose detail is open; one at a time. */
  openId: string | null;
  onOpenChange: (personId: string | null) => void;
  /** Opens the choose-for-interview preview for one application; absent when this member may not choose. */
  onChoose?: ((applicationId: string) => void) | undefined;
}) {
  const t = useTranslations();
  const listed = assessedRows(rows);
  const pick = topPick(rows);
  const swatch = 'h-2 w-3.5 rounded-full';
  return (
    <Card as="section" flush aria-labelledby="ranked-candidates-title" id="ranked-candidates">
      <div className="flex flex-col gap-3 px-6 pt-5 pb-4">
        <h2 id="ranked-candidates-title" className="text-section text-text">
          {t('ranking.board.list')}
        </h2>
        <ul className="flex flex-wrap gap-4 text-meta text-text-2">
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`score-solid ${swatch}`} />
            {t('ranking.board.keyBacked')}
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`score-hatch ${swatch}`} />
            {t('ranking.board.keyClaim')}
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`${swatch} bg-score-track ring-1 ring-border-strong ring-inset`} />
            {t('ranking.board.keyNone')}
          </li>
        </ul>
      </div>
      {listed.length === 0 ? (
        <Empty
          className="border-t border-border"
          title={t('ranking.board.emptyTitle')}
          action={
            // Built from an opaque id, which typed routes cannot check.
            <Link href={`/app/jobs/${jobId}/import` as Route} className={buttonClassName('secondary')}>
              {t('ranking.board.emptyAction')}
            </Link>
          }
        >
          {t('ranking.board.emptyBody')}
        </Empty>
      ) : (
        <ol>
          {listed.map((row) => (
            <li key={row.id} id={rankedRowId(row.personId)}>
              <Row
                row={row}
                jobId={jobId}
                isPick={row.personId === pick}
                open={openId === row.personId}
                onOpenChange={(open) => onOpenChange(open ? row.personId : null)}
                onChoose={onChoose}
              />
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function Row({
  row,
  jobId,
  isPick,
  open,
  onOpenChange,
  onChoose,
}: {
  row: CandidateRow;
  jobId: string;
  isPick: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose?: ((applicationId: string) => void) | undefined;
}) {
  const t = useTranslations();
  const name = rowName(row, t('ranking.unnamed'), t('ranking.nameNotRead'));
  const { score } = row;
  const figures = scoreOf(score);
  // SAFETY: the ring's solid arc is the backed score; a claims-only row's dotted arc runs to its band's top, as its
  // name states the band and never the exact "up to" (AIV-P1-277, AGENTS.md 1.6).
  const upTo = figures && Math.max(figures.backed, figures.band?.to ?? figures.upTo);
  return (
    <Accordion
      open={open}
      onOpenChange={onOpenChange}
      toggleLabel={t('ranking.board.details', { name })}
      leading={
        <span className="flex flex-none items-center gap-3">
          {score && (
            // SAFETY: the top pick is named in words with an ink outline, never by colour alone (DESIGN.md).
            <Chip tone={isPick ? 'ink' : 'neutral'} className="whitespace-nowrap tabular-nums">
              {isPick ? t('ranking.simple.topPick') : <RankWords score={score} />}
            </Chip>
          )}
          {!row.fileName && row.name && <Tile className="rounded-full">{chartInitials(row.name)}</Tile>}
        </span>
      }
      title={<h3 className="text-card text-text">{name}</h3>}
      meta={
        score
          ? t('ranking.board.meets', { meets: score.meetsNeed, count: score.competencyCount })
          : t('ranking.noEvidence')
      }
      action={
        <span className="flex flex-none items-center gap-4">
          {figures && upTo !== null && (
            <Ring
              size="inline"
              value={figures.backed}
              upTo={upTo}
              label={formatScore(t, figures).caption}
              unavailableLabel={t('score.unavailable')}
            />
          )}
          {/* Nothing to score reads "Needs more evidence", as its bucket counts it (AIV-P1-325). */}
          <SuggestionBadge score={score ?? { backedScore: 0, verifiedScore: null }} />
        </span>
      }
    >
      <div className="grid gap-6 md:grid-cols-2">
        {score && (
          <ul className="flex flex-col gap-2">
            {score.skills.map((s) => (
              <li key={s.name} className="flex flex-col">
                <span className="text-meta text-text">{s.name}</span>
                <NeedLevelBar
                  proven={s.proven}
                  claimed={s.claimed}
                  needed={s.levelNeeded}
                  text={t('ranking.simple.panel.barText', { proven: s.proven, needed: s.levelNeeded })}
                  label={
                    s.claimed > s.proven
                      ? t('ranking.simple.panel.barClaimed', {
                          name: s.name,
                          proven: s.proven,
                          claimed: s.claimed,
                          needed: s.levelNeeded,
                        })
                      : t('ranking.simple.panel.bar', { name: s.name, proven: s.proven, needed: s.levelNeeded })
                  }
                  unavailableLabel={t('score.unavailable')}
                />
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-col gap-3">
          {/* SAFETY: a claim is never "Strongest evidence": it counts 0 (AGENTS.md 1.6). */}
          <p className="text-eyebrow text-text-3 uppercase">
            {t(score?.reason?.claim ? 'ranking.board.nothingBacked' : 'ranking.board.strongest')}
          </p>
          {score?.reason ? (
            <ReasonLine reason={score.reason} glance={score.glance} personId={row.personId} jobId={jobId} />
          ) : (
            <p className="text-meta text-text-2">{t('ranking.board.nothingCited')}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
            <Link
              href={profileHref(row.personId, jobId) as Route}
              aria-label={t('ranking.board.openProfileFor', { name })}
              className={buttonClassName('secondary', 'compact')}
            >
              {t('ranking.board.openProfile')}
            </Link>
            {onChoose && score && (
              <Button
                size="compact"
                variant="secondary"
                aria-label={t('ranking.simple.inviteFor', { name })}
                onClick={() => onChoose(row.id)}
              >
                {t('ranking.simple.invite')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Accordion>
  );
}
