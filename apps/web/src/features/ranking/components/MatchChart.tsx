'use client';
// AIV-P1-263: "Match against proof", board S.3 (docs/01-design/artboards/SimpleResults.dc.html): match across,
// verified share up, the top 3 filled. Deviations:
// - the dots name themselves to assistive technology and the same figures follow as a table, but a dot does not open
//   the side panel: the table's match buttons do, one tab stop per row instead of a second set of 21;
// - the lower zone reads "Strong match · ask for proof", not "Strong on paper", which is reserved for claims-only
//   candidates (AIV-P1-165); a candidate with no verified share yet is not plotted, and the line under the chart says
//   how many, so no one is silently left out (AGENTS.md 1.5);
// - the horizontal axis starts at the nearest ten below the lowest match, as the board's 30%, so the dots spread;
// - each dot carries its person's first name, not initials, and is a keyboard stop (AIV-P1-385); a hatched bar from the
//   dot to the "up to" match draws what claims could add, never solid (they count zero, AGENTS.md 1.6);
// - the filled dots are the top 3 with a score (`topThree`), and a top-3 person not plotted is named under the chart;
// - the two zones are explained under the chart, and an empty Interview zone says why (the artboard draws neither);
// - with every match 0 the card reads "Nothing to plot yet: no one has evidence backing a skill" and draws no axes
//   (AIV-P1-277); the board draws no empty state;
// - the score axis and the dots read "68 of 100 backed by evidence", not "68% match" (AIV-P1-328: one notation), and
//   the table under it gives each score as "68 of 100"; the verified share stays a percentage, as it is a share.

import { useTranslations } from '@credalent/i18n/react';
import { rowName, type CandidateRow } from '../domain/ranking.ts';
import { scored, topThree, verifiedPercent } from '../domain/simple.ts';

const W = 620;
const H = 380;
const PAD = { left: 48, right: 16, top: 16, bottom: 40 };
// A placeholder ("Name not read yet") stays whole: its first word would read as a name.
const firstName = (name: string, named: boolean) => (named ? (name.split(/\s+/)[0] ?? name) : name);

export function MatchChart({ rows }: { rows: CandidateRow[] }) {
  const t = useTranslations('ranking');
  const tc = useTranslations('tableCards');
  const s = useTranslations('score');
  const top = new Set(topThree(rows).map((row) => row.id));
  const all = scored(rows).map((row) => ({
    id: row.id,
    name: rowName(row, t('unnamed'), t('nameNotRead')),
    named: Boolean(row.name),
    match: row.score.backedScore,
    upTo: row.score.upperBound,
    verified: verifiedPercent(row.score),
    top: top.has(row.id),
  }));
  const points = all.flatMap((p) => (p.verified === null ? [] : [{ ...p, verified: p.verified }]));
  const unplottedTop = all.filter((p) => p.verified === null && p.top).map((p) => p.name);
  const interviewZoneEmpty = !points.some((p) => p.match >= 70 && p.verified >= 50);
  const missing = scored(rows).length - points.length;
  const nothing = scored(rows).every((row) => row.score.backedScore === 0);
  const low = Math.max(0, Math.floor((Math.min(100, ...points.map((p) => p.match)) - 1) / 10) * 10);
  const x = (match: number) => PAD.left + ((match - low) / (100 - low)) * (W - PAD.left - PAD.right);
  const y = (verified: number) => PAD.top + (1 - verified / 100) * (H - PAD.top - PAD.bottom);
  const label = (p: (typeof points)[number]) =>
    t('simple.chart.dot', { name: p.name, match: p.match, verified: p.verified });

  return (
    <section
      aria-labelledby="match-chart"
      className="flex min-w-0 flex-col gap-2.5 rounded-card border border-border bg-surface p-5 shadow-1"
    >
      <h2 id="match-chart" className="font-display text-section text-text">
        {t('simple.chart.title')}
      </h2>
      {/* Every match 0: one line says why the chart is empty, not an intro to marks that are not there (AIV-P1-277). */}
      {nothing ? (
        <p className="text-body text-text">{t('simple.chart.nothing')}</p>
      ) : (
        <p className="text-meta text-text-2">{t('simple.chart.intro')}</p>
      )}
      {/* Nothing to plot draws no axes: an empty scale would read as a finding. The line below says why. */}
      {points.length > 0 && (
        // Below 640 px the chart keeps its drawn width and scrolls sideways in a named, focusable region; the fade at
        // its end says there is more (AIV-P1-357).
        <div className="relative">
          <div
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll box takes focus so the keyboard can scroll it (WCAG 2.1.1)
            tabIndex={0}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a scroll box that must be named and focusable
            role="region"
            aria-label={tc('chartScroll')}
            className="overflow-x-auto rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="block h-auto w-full max-w-4xl text-text max-sm:min-w-155"
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG chart: a group of named marks, not a form
              role="group"
              aria-label={t('simple.chart.label', { count: points.length })}
            >
              <defs>
                <pattern
                  id="claim-hatch"
                  width="5"
                  height="5"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line x1="0" y1="0" x2="0" y2="5" stroke="currentColor" strokeWidth="2" />
                </pattern>
              </defs>
              {/* The two zones the suggestions name: Interview (match 70+, verified 50+) and Verify first (match 60+). */}
              <g aria-hidden="true" className="text-meta">
                <rect
                  x={x(Math.max(low, 70))}
                  y={y(100)}
                  width={x(100) - x(Math.max(low, 70))}
                  height={y(50) - y(100)}
                  className="fill-ok-bg"
                />
                <rect
                  x={x(Math.max(low, 60))}
                  y={y(50)}
                  width={x(100) - x(Math.max(low, 60))}
                  height={y(0) - y(50)}
                  className="fill-info-bg"
                />
                <text x={x(100) - 8} y={y(100) + 18} textAnchor="end" className="fill-ok-text font-semibold">
                  {t('simple.chart.interviewZone')}
                </text>
                {interviewZoneEmpty && (
                  <text x={x(100) - 8} y={y(100) + 36} textAnchor="end" className="fill-ok-text">
                    {t('simple.chart.interviewZoneEmpty')}
                  </text>
                )}
                <text x={x(100) - 8} y={y(0) - 10} textAnchor="end" className="fill-info-text font-semibold">
                  {t('simple.chart.proofZone')}
                </text>
                <text
                  x={(PAD.left + W - PAD.right) / 2}
                  y={H - 2}
                  textAnchor="middle"
                  className="fill-text-2 font-semibold"
                >
                  {t('simple.chart.xAxis')}
                </text>
                <text
                  x={12}
                  y={(PAD.top + H - PAD.bottom) / 2}
                  textAnchor="middle"
                  transform={`rotate(-90 12 ${(PAD.top + H - PAD.bottom) / 2})`}
                  className="fill-text-2 font-semibold"
                >
                  {t('simple.chart.yAxis')}
                </text>
                {Array.from({ length: (100 - low) / 10 + 1 }, (_, i) => low + i * 10).map((v) => (
                  <text key={`x${v}`} x={x(v)} y={H - 16} textAnchor="middle" className="fill-text-2">
                    {v}
                  </text>
                ))}
                {[0, 20, 40, 60, 80, 100].map((v) => (
                  <g key={`y${v}`}>
                    <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} className="stroke-border" />
                    <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" className="fill-text-2">
                      {t('simple.percent', { value: v })}
                    </text>
                  </g>
                ))}
              </g>
              {points.map((p) => (
                <g
                  key={p.id}
                  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG mark, named for assistive technology
                  role="img"
                  aria-label={label(p)}
                  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a dot is a stop so a keyboard user hears who it is
                  tabIndex={0}
                  className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <title>{label(p)}</title>
                  {p.upTo > p.match && (
                    // Hatched, never solid: what claims could add is not backed (AGENTS.md 1.6).
                    <rect
                      x={x(p.match)}
                      y={y(p.verified) - 3}
                      width={x(Math.min(100, p.upTo)) - x(p.match)}
                      height="6"
                      fill="url(#claim-hatch)"
                      aria-hidden="true"
                    />
                  )}
                  <circle
                    cx={x(p.match)}
                    cy={y(p.verified)}
                    r="11"
                    strokeWidth="2"
                    className={p.top ? 'fill-text stroke-text' : 'fill-surface stroke-text'}
                  />
                  <text
                    x={x(p.match)}
                    y={y(p.verified) - 16}
                    textAnchor="middle"
                    aria-hidden="true"
                    // In the chart's own units; the halo keeps the name readable over a zone or a line.
                    fontSize={11}
                    paintOrder="stroke"
                    className="fill-text stroke-surface stroke-[3px] font-bold"
                  >
                    {firstName(p.name, p.named)}
                  </text>
                </g>
              ))}
            </svg>
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 end-0 w-8 bg-linear-to-l from-surface to-transparent sm:hidden rtl:bg-linear-to-r"
          />
        </div>
      )}
      {points.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-meta text-text-2">
          <li>{t('simple.chart.interviewZoneNote')}</li>
          <li>{t('simple.chart.proofZoneNote')}</li>
          <li>{t('simple.chart.hatchNote')}</li>
        </ul>
      )}
      {missing > 0 && !nothing && (
        <p className="text-meta text-text-2">{t('simple.chart.notPlotted', { count: missing })}</p>
      )}
      {unplottedTop.length > 0 && !nothing && (
        <p className="text-meta text-text-2">
          {t('simple.chart.topNotPlotted', { names: unplottedTop.join(', '), count: unplottedTop.length })}
        </p>
      )}
      {points.length > 0 && (
        <details className="text-meta">
          <summary className="w-fit cursor-pointer rounded-xs py-2 text-text underline underline-offset-2">
            {t('simple.chart.asTable')}
          </summary>
          <table className="w-full text-start">
            <thead>
              <tr>
                <th scope="col" className="py-1 text-start">
                  {t('columns.candidate')}
                </th>
                <th scope="col" className="py-1 text-end">
                  {t('columns.score')}
                </th>
                <th scope="col" className="py-1 text-end">
                  {t('columns.verified')}
                </th>
                <th scope="col" className="py-1 text-end">
                  {t('simple.chart.upToColumn')}
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.id}>
                  <th scope="row" className="py-1 text-start font-normal">
                    {p.name}
                  </th>
                  <td className="py-1 text-end tabular-nums">{s('ofHundred', { score: p.match })}</td>
                  <td className="py-1 text-end tabular-nums">{t('simple.percent', { value: p.verified })}</td>
                  <td className="py-1 text-end tabular-nums">{s('ofHundred', { score: p.upTo })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}
