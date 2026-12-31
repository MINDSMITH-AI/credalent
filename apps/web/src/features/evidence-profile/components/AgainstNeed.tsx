'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, ClaimHatch, IconButton, NeedVsProvenBar } from '@credalent/ui';
import { ChartBar, Radar as RadarIcon } from 'lucide-react';
import { useCallback, useId, useState } from 'react';
import {
  claimedLevels,
  needSummary,
  RADAR,
  RADAR_NARROW,
  radarLabel,
  radarPoint,
  radarShape,
  type NeedRow,
} from '../domain/needs.ts';

// AIV-P1-044, AIV-P1-530: "Against what the job needs" of the Candidate artboard. The radar of covered, claimed and
// needed levels is the default view; an icon button switches to "At the needed level on 3 of 8 competencies", one
// need-versus-proven bar per competency, and back. The choice is not remembered: every visit starts on the radar.
// Deviations, each for a rule, the data or the shared components:
// - one view at a time with a switch (owner, 14 Dec 2026), where the artboard draws the two side by side;
// - covered by evidence is light green with an outline and the job need an ink line (owner, DESIGN.md), where
//   backed is cobalt everywhere else and the claim hatch is cobalt; the legend stands under the chart (AIV-P1-690); a claim is the hatch with a dashed edge, never green, and counts 0;
// - the radar view lists the competencies nothing was inspected for under the chart, with their "Request evidence",
//   so that action is not hidden behind the switch;
// - a bar's text equivalent is "Cost and reliability: proven 1, claimed 4, job needs 2" (the ticket's Gherkin);
// - rows and axes are in the order of "Competency by competency" (heaviest first);
// - with fewer than three competencies there is only the bars view and no switch: two axes enclose no shape;
// - the footnote says "their claims", is left out when no claim reaches a need, and reads "1 of the 2 gaps would
//   close…" when only some do (AGENTS.md 1.6);
// - AIV-P1-257: a row nothing was inspected for reads "Not inspected yet" (neutral), never "N short";
// - AIV-P1-455: such a row carries "Request evidence" for that competency; it opens a preview and sends nothing;
// - AIV-P1-783: one the candidate said they cannot share evidence for says so in its place.

const swatch = 'h-2.5 w-4.5 rounded-xs';

function Legend() {
  const t = useTranslations('againstNeed');
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-meta text-text-2">
      <li className="inline-flex items-center gap-2">
        <span aria-hidden="true" className={`score-covered ${swatch}`} />
        {t('legendProven')}
      </li>
      <li className="inline-flex items-center gap-2">
        <span aria-hidden="true" className="w-4.5 border-t-3 border-text" />
        {t('legendNeeded')}
      </li>
      <li className="inline-flex items-center gap-2">
        <span aria-hidden="true" className={`score-hatch ${swatch}`} />
        {t('legendClaimed')}
      </li>
    </ul>
  );
}

function Radar({ rows }: { rows: readonly NeedRow[] }) {
  const t = useTranslations('againstNeed');
  const tp = useTranslations('proficiency');
  const hatch = useId();
  const n = rows.length;
  // Scaled down, the wide box's labels are unreadable on a phone, so a narrow card draws its own box. SVG has no
  // CSS way to change its geometry, hence the measurement.
  const [narrow, setNarrow] = useState(false);
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setNarrow((entry?.contentRect.width ?? 0) < 560));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const box = narrow ? RADAR_NARROW : RADAR;
  const shape = (levels: readonly number[]) => radarShape(levels, box);
  const point = (i: number, distance: number) => radarPoint(i, n, distance, box);
  const rings = Array.from({ length: box.levels }, (_, i) => i + 1);
  const covered = shape(rows.map((row) => row.proven));
  const claim = shape(claimedLevels(rows));
  const labels = rows.map((row, i) => {
    const [x, y] = point(i, box.r + (narrow ? 12 : 16));
    const lines = radarLabel(row.name, box.line);
    // Lines are `leading` apart; above the centre they grow upward, below it downward, so they stay clear of the rings.
    const above = y < box.cy - 4;
    const below = y > box.cy + 4;
    const rise = (lines.length - 1) * box.leading;
    const first = y + 4 - (above ? rise : below ? -box.leading / 2 : rise / 2);
    const side = Math.round(x - box.cx);
    return { row, x, lines, first, anchor: Math.abs(side) < 4 ? 'middle' : side > 0 ? 'start' : 'end' } as const;
  });
  // The box ends at the labels, so the legend stands right under the chart (AIV-P1-690), and grows to hold the widest
  // one, so no name is ever clipped. The width of a line is estimated from its characters, generously.
  const top = Math.min(box.cy - box.r, ...labels.map((l) => l.first - box.leading));
  const bottom = Math.max(box.cy + box.r, ...labels.map((l) => l.first + l.lines.length * box.leading));
  const widest = (l: (typeof labels)[number]) => Math.max(...l.lines.map((line) => line.length)) * box.font * 0.58;
  const left = Math.min(0, ...labels.map((l) => (l.anchor === 'end' ? l.x - widest(l) : 0)));
  const right = Math.max(box.width, ...labels.map((l) => (l.anchor === 'start' ? l.x + widest(l) : 0)));
  return (
    <div ref={measure}>
      <svg
        viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
        // A group, not an image: its axis labels are tab stops (AIV-P1-172). The label still names every competency.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG chart has no HTML grouping tag
        role="group"
        aria-label={t('radar', {
          count: n,
          levels: rows
            .map(({ name, proven, claimed, needed }) =>
              t('bar', { name, proven, claimed, needed: tp('level', { level: needed }) }),
            )
            .join('; '),
        })}
        className={`mx-auto block h-auto w-full ${narrow ? 'max-w-100' : 'max-w-180'}`}
      >
        <ClaimHatch id={hatch} />
        {/* SAFETY: the claim lies under the covered shape, which is masked out of it first, so a claim never shows as
          covered and never widens the green (AGENTS.md 1.6). */}
        <polygon
          data-part="claimed"
          points={claim}
          fill={`url(#${hatch})`}
          strokeWidth="1.5"
          strokeDasharray="4 4"
          className="stroke-claim-b"
        />
        <polygon points={covered} className="fill-surface" />
        {rings.map((level) => (
          <polygon
            key={level}
            points={shape(rows.map(() => level))}
            fill="none"
            strokeWidth="1"
            className="stroke-border-strong"
          />
        ))}
        {rows.map((row, i) => {
          const [x, y] = point(i, box.r);
          return (
            <line
              key={row.competencyId}
              x1={box.cx}
              y1={box.cy}
              x2={x}
              y2={y}
              strokeWidth="1"
              className="stroke-border"
            />
          );
        })}
        <polygon
          data-part="covered"
          points={covered}
          strokeWidth="2.5"
          strokeLinejoin="round"
          className="fill-ok-border/60 stroke-ok-text"
        />
        <polygon
          data-part="need"
          points={shape(rows.map((row) => row.needed))}
          fill="none"
          strokeWidth="2.5"
          strokeLinejoin="round"
          className="stroke-text"
        />
        {rows.map((row, i) => {
          const [x, y] = point(i, (row.needed / box.levels) * box.r);
          return <rect key={row.competencyId} x={x - 3.5} y={y - 3.5} width="7" height="7" className="fill-text" />;
        })}
        {rows.map((row, i) => {
          if (row.claimed <= row.proven) return null;
          const [x, y] = point(i, (row.claimed / box.levels) * box.r);
          return (
            <circle
              key={row.competencyId}
              cx={x}
              cy={y}
              r="4"
              strokeWidth="2"
              className="fill-surface stroke-claim-b"
            />
          );
        })}
        {labels.map(({ row, x, lines, first, anchor }) => (
          <g
            key={row.competencyId}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG label has no HTML tag; ARIA img names it
            role="img"
            aria-label={row.name}
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the axis label is reachable so its full name is announced (AIV-P1-172)
            tabIndex={0}
            className="rounded-sm"
          >
            <title>{row.name}</title>
            {/* Logical anchors would flip with the page's direction; the chart's geometry does not. */}
            <text textAnchor={anchor} direction="ltr" fontSize={box.font} className="fill-text">
              {lines.map((line, at) => (
                <tspan key={`${at}:${line}`} x={x} y={first + at * box.leading}>
                  {/* A line break is a word break: without the space, the text reads "inproduction". */}
                  {at < lines.length - 1 ? `${line} ` : line}
                </tspan>
              ))}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function AgainstNeed({
  rows,
  onRequest,
}: {
  rows: readonly NeedRow[];
  /** One competency's request preview (AIV-P1-455), for admins and recruiters; it sends nothing. */
  onRequest?: ((competencyId: string) => void) | null | undefined;
}) {
  const t = useTranslations();
  const { meets, gaps, closing } = needSummary(rows);
  const charted = rows.length >= 3;
  // The radar every time the profile opens: the choice is deliberately not stored.
  const [bars, setBars] = useState(false);
  const radar = charted && !bars;
  const unseen = rows.filter((row) => row.inspected === false && row.proven < row.needed);
  // Nothing inspected for it yet: ask the candidate for work that shows it (AIV-P1-455).
  const request = (row: NeedRow) =>
    row.notShared ? (
      <p className="pb-3 text-meta text-text-2">{t('againstNeed.notShared')}</p>
    ) : (
      onRequest && (
        <Button
          className="mb-3"
          aria-label={t('againstNeed.requestFor', { name: row.name })}
          onClick={() => onRequest(row.competencyId)}
        >
          {t('againstNeed.request')}
        </Button>
      )
    );
  return (
    <Card>
      <section aria-labelledby="needs" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="needs" tabIndex={-1} className="scroll-mt-6 font-display text-section text-text">
            {t('againstNeed.title')}
          </h2>
          {charted && (
            <IconButton
              label={t(bars ? 'againstNeed.showRadar' : 'againstNeed.showBars')}
              icon={
                bars ? (
                  <RadarIcon aria-hidden="true" className="size-4" />
                ) : (
                  <ChartBar aria-hidden="true" className="size-4" />
                )
              }
              onClick={() => setBars(!bars)}
            />
          )}
        </div>
        {radar ? (
          <>
            <Radar rows={rows} />
            <Legend />
            {unseen.length > 0 && (
              <ul className="flex flex-col">
                {unseen.map((row) => (
                  <li
                    key={row.competencyId}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3"
                  >
                    <span className="min-w-0 flex-1 basis-60">
                      <span className="block text-body font-bold text-text">{row.name}</span>
                      <span className="block pb-3 text-meta text-text-2">
                        {t(row.claimed > 0 ? 'score.notInspectedClaimed' : 'score.notInspected')}
                      </span>
                    </span>
                    {request(row)}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="flex flex-col">
            <h3 className="pb-3 text-card text-text">{t('againstNeed.summary', { meets, count: rows.length })}</h3>
            <ul>
              {rows.map((row) => (
                <li key={row.competencyId} className="border-t border-border">
                  <NeedVsProvenBar
                    covered
                    name={row.name}
                    proven={row.proven}
                    claimed={row.claimed}
                    needed={row.needed}
                    levelLabel={(v) => t('score.level', { ...v, needed: t('proficiency.level', { level: v.needed }) })}
                    barLabel={(v) =>
                      t('againstNeed.bar', {
                        ...v,
                        needed: t('proficiency.level', { level: v.needed }),
                        name: row.name,
                      })
                    }
                    aboveLabel={t('score.aboveNeed')}
                    meetsLabel={t('score.meetsNeed')}
                    shortLabel={(short, claimed) => t(claimed ? 'score.shortClaimed' : 'score.short', { short })}
                    partlyLabel={(short) => t('score.shortPartlyClaimed', { short })}
                    // SAFETY: only for a row nothing was inspected for; inspected work below the need stays "N short".
                    notInspectedLabel={
                      row.inspected === false
                        ? (claimed) => t(claimed ? 'score.notInspectedClaimed' : 'score.notInspected')
                        : undefined
                    }
                    unavailableLabel={t('score.unavailable')}
                  />
                  {row.inspected === false && row.proven < row.needed && request(row)}
                </li>
              ))}
            </ul>
            <Legend />
          </div>
        )}
        <p className="border-t border-border pt-3 text-meta text-text-2">
          {t('againstNeed.footnote')}
          {closing > 0 &&
            ` ${t(closing === gaps ? 'againstNeed.gapsClose' : 'againstNeed.gapsCloseSome', { gaps, closing })}`}
        </p>
      </section>
    </Card>
  );
}
