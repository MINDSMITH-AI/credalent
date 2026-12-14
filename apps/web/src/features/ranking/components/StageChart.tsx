'use client';
// AIV-P1-035: "Who is ahead, and how sure are we?", the Candidates artboard (docs/01-design/artboards/Candidates.dc.html).
// AIV-P1-510: titled "Who is ahead at each stage", as the page head (R-Ranking 5.1) now asks the artboard's question.
// Deviations:
// - it draws the top 7 scored rows of the table's filtered rows, not the artboard's fixed copy, so it follows the search
//   and the Stage filter (the filter offers intake stages, so "Not yet interviewed" is not a literal choice);
// - each dot is a keyboard stop named "<name>, <backed>, <range>, <stage>", and the same figures
//   follow as a table for screen readers (the artboard's one label for the whole chart has no per-dot stop);
// - the artboard has no empty state: with no scored row the card keeps its title and caption and draws no axes, one line
//   saying why ("No one assessed yet", "No evidence to score yet" or "No one to chart with these filters." (the table says "No candidates match these filters." once, AIV-P1-496);
// - the caption reads "The dot is what the evidence backs so far", not "what is proven so far" (copy lint, AIV-P1-323);
// - a claims-only row's hatched range ends in two caps, the band's ends, as its range reads in the table;
// - dots are kept at least 31 apart in a column so seven never overlap;
// - the artboard's 820 px minimum width and sideways scroll stay, but only inside a focusable, named scroll region, so
//   the page never scrolls sideways; its height is a whole 304 px (the artboard's `auto` gave a fractional page height),
//   which leaves empty space above and below under 1000 px wide and centres the drawing above 1000 px;
// - AIV-P1-530: the stage names sit above the plot, the dots are cobalt (--score-fill) and an open claim is the claim
//   hatch, where the artboard draws them in ink with the names below;
// - the card's header gap and caption width follow the artboard; nothing moves, so there is no motion to switch off.

import { Card } from '@credalent/ui';
import { useTranslations } from '@credalent/i18n/react';
import { useId } from 'react';
import { labelName, type CandidateRow } from '../domain/ranking.ts';
import { CHART, STAGES, chartInitials, chartPoints, columnCentre, columnEdge, scoreY } from '../domain/stageChart.ts';

const GRID = [0, 25, 50, 75, 100];

export function StageChart({ rows, anyAssessed }: { rows: CandidateRow[]; anyAssessed: boolean }) {
  const t = useTranslations('ranking');
  const tScore = useTranslations('score');
  const hatch = useId();
  const points = chartPoints(rows, (row) => {
    // An unread name carries its file name, as the table's controls do, so unread rows stay apart (WCAG 2.4.6).
    const name = labelName(row, t('unnamed'), t('nameNotReadFile', { file: row.fileName ?? '' }));
    return { name, initials: row.name && !row.fileName ? chartInitials(row.name) : t('stageChart.initialsUnknown') };
  });
  // Rows match but none is scored: say why, never "No one assessed yet" beside a footer that counts them assessed.
  const empty =
    rows.length === 0 && anyAssessed
      ? t('stageChart.emptyFiltered')
      : rows.some((row) => row.noEvidence)
        ? t('noEvidence')
        : t('stageChart.empty');
  const stage = (column: number) => t('stageChart.stage', { stage: column });
  // The range as the table states it: the exact "up to" (AIV-P1-488), nothing to add when no claim is open.
  const range = (p: (typeof points)[number]) =>
    p.upTo > p.backed ? tScore('upToCompact', { upTo: p.upTo }) : t('stageChart.noClaims');
  const dot = (p: (typeof points)[number]) =>
    t('stageChart.dot', { name: p.name, backed: p.backed, range: range(p), stage: stage(p.column) });

  return (
    <Card
      as="section"
      flush
      aria-labelledby="stage-chart"
      className="min-w-0"
      contentClassName="flex flex-col gap-2 pt-5"
    >
      <div className="flex flex-col gap-0.5 px-5">
        <h2 id="stage-chart" className="font-display text-section text-text">
          {t('stageChart.title')}
        </h2>
        <p className="text-meta text-text-2">{t('stageChart.caption')}</p>
      </div>
      {points.length === 0 ? (
        <p className="px-5 pb-5 text-body text-text">{empty}</p>
      ) : (
        // Only the chart scrolls sideways, never the page (w-0 min-w-full keeps its 820 px out of the page width); a keyboard user can reach it (WCAG 2.1.1).
        <div
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a named scroll area, not a landmark list
          role="region"
          aria-label={t('stageChart.scroll')}
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll area is a stop so it scrolls by keyboard
          tabIndex={0}
          className="w-0 min-w-full overflow-x-auto px-3 pb-4 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus"
        >
          <svg
            viewBox={`0 0 ${CHART.width} ${CHART.height}`}
            className="block h-82.5 w-full min-w-205 text-text"
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG chart: a group of named marks, not a form
            role="group"
            aria-label={t('stageChart.label', { count: points.length })}
          >
            <pattern id={hatch} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
              <rect width="5" height="5" fill="var(--claim-a)" />
              <rect width="2" height="5" fill="var(--claim-b)" />
            </pattern>
            <g aria-hidden="true" className="text-meta">
              {GRID.map((v) => (
                <g key={v}>
                  <line x1={CHART.left} x2={CHART.right} y1={scoreY(v)} y2={scoreY(v)} className="stroke-border" />
                  <text x={CHART.left - 12} y={scoreY(v) + 4} textAnchor="end" className="fill-text-2">
                    {v}
                  </text>
                </g>
              ))}
              {Array.from({ length: STAGES }, (_, c) => (
                <g key={c}>
                  {c > 0 && (
                    <line
                      x1={columnEdge(c)}
                      x2={columnEdge(c)}
                      y1={CHART.labelY - 14}
                      y2={CHART.bottom}
                      className="stroke-border"
                    />
                  )}
                  <text
                    x={columnCentre(c)}
                    y={CHART.labelY}
                    textAnchor="middle"
                    className="fill-text text-body font-bold"
                  >
                    {stage(c)}
                  </text>
                  {!points.some((p) => p.column === c) && (
                    <text x={columnCentre(c)} y={scoreY(50)} textAnchor="middle" className="fill-text-3">
                      {t('stageChart.nobody')}
                    </text>
                  )}
                </g>
              ))}
            </g>
            {points.map((p) => (
              <g
                key={p.id}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG mark, named for assistive technology
                role="img"
                aria-label={dot(p)}
                // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a dot is a stop so a keyboard user hears who it is
                tabIndex={0}
                className="focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus"
              >
                {p.bound > p.backed && (
                  <>
                    <rect
                      data-part="claimed"
                      x={p.x - 3}
                      y={scoreY(p.bound)}
                      width="6"
                      height={scoreY(p.backed) - scoreY(p.bound)}
                      rx="3"
                      fill={`url(#${hatch})`}
                      className="stroke-claim-b"
                    />
                    {/* A claims-only row's cap spans its band, as its range reads in the table (AIV-P1-277). */}
                    {[p.band?.from ?? p.bound, p.bound].map((v, i) => (
                      <line
                        key={i}
                        x1={p.x - 7}
                        x2={p.x + 7}
                        y1={scoreY(v)}
                        y2={scoreY(v)}
                        strokeWidth="2"
                        className="stroke-claim-b"
                      />
                    ))}
                  </>
                )}
                <circle
                  cx={p.x}
                  cy={scoreY(p.backed)}
                  r="15"
                  strokeWidth="2"
                  className="fill-score-fill stroke-surface"
                />
                <text
                  x={p.x}
                  y={scoreY(p.backed) + 4}
                  textAnchor="middle"
                  aria-hidden="true"
                  className="fill-on-brand text-meta font-bold"
                >
                  {p.initials}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}
      {points.length > 0 && (
        // A table ignores the 1 px width of sr-only, so a clipped div holds it and the page does not widen.
        <div className="sr-only">
          <table>
            <caption>{t('stageChart.tableCaption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('columns.candidate')}</th>
                <th scope="col">{t('stageChart.stageColumn')}</th>
                <th scope="col">{t('stageChart.backed')}</th>
                <th scope="col">{t('stageChart.bound')}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.id}>
                  <th scope="row">{p.name}</th>
                  <td>{stage(p.column)}</td>
                  <td>{p.backed}</td>
                  <td>{range(p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
