'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, IconButton, NeedVsProvenBar } from '@credalent/ui';
import { ChartBar, Radar as RadarIcon } from 'lucide-react';
import { useId, useState } from 'react';
import {
  claimedLevels,
  needSummary,
  RADAR,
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
// - covered by evidence is light green with an outline and the job need a cobalt line (owner, DESIGN.md), where
//   backed is cobalt everywhere else; a claim is the hatch with a dashed edge, never green, and counts 0;
// - the radar view lists the competencies nothing was inspected for under the chart, with their "Request evidence",
//   so that action is not hidden behind the switch;
// - a bar's text equivalent is "Cost and reliability: proven 1, claimed 4, job needs 2" (the ticket's Gherkin);
// - rows and axes are in the order of "Competency by competency" (heaviest first);
// - with fewer than three competencies there is only the bars view and no switch: two axes enclose no shape;
// - the footnote says "their claims", is left out when no claim reaches a need, and reads "1 of the 2 gaps would
//   close…" when only some do (AGENTS.md 1.6);
// - AIV-P1-257: a row nothing was inspected for reads "Not inspected yet" (neutral), never "N short";
// - AIV-P1-455: such a row carries "Request evidence" for that competency; it opens a preview and sends nothing.

const swatch = 'h-2.5 w-4.5 rounded-xs';

function Radar({ rows }: { rows: readonly NeedRow[] }) {
  const t = useTranslations('againstNeed');
  const hatch = useId();
  const n = rows.length;
  const rings = Array.from({ length: RADAR.levels }, (_, i) => i + 1);
  const covered = radarShape(rows.map((row) => row.proven));
  const claim = radarShape(claimedLevels(rows));
  const labels = rows.map((row, i) => {
    const [x, y] = radarPoint(i, n, RADAR.r + 16);
    const lines = radarLabel(row.name);
    // Lines are 16 apart; above the centre they grow upward, below it downward, so they stay clear of the rings.
    const above = y < RADAR.cy - 4;
    const below = y > RADAR.cy + 4;
    const first = y + 4 - (above ? (lines.length - 1) * 16 : below ? -8 : (lines.length - 1) * 8);
    const side = Math.round(x - RADAR.cx);
    return { row, x, lines, first, anchor: Math.abs(side) < 4 ? 'middle' : side > 0 ? 'start' : 'end' } as const;
  });
  // The box grows to hold the tallest label, so no name is ever clipped.
  const top = Math.min(0, ...labels.map((l) => l.first - 16));
  const bottom = Math.max(RADAR.height, ...labels.map((l) => l.first + l.lines.length * 16));
  return (
    <svg
      viewBox={`0 ${top} ${RADAR.width} ${bottom - top}`}
      // A group, not an image: its axis labels are tab stops (AIV-P1-172). The label still names every competency.
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG chart has no HTML grouping tag
      role="group"
      aria-label={t('radar', {
        count: n,
        levels: rows.map(({ name, proven, claimed, needed }) => t('bar', { name, proven, claimed, needed })).join('; '),
      })}
      className="mx-auto block h-auto w-full max-w-180"
    >
      <pattern id={hatch} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
        <rect width="5" height="5" fill="var(--claim-a)" />
        <rect width="2" height="5" fill="var(--claim-b)" />
      </pattern>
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
          points={radarShape(rows.map(() => level))}
          fill="none"
          strokeWidth="1"
          className="stroke-border-strong"
        />
      ))}
      {rows.map((row, i) => {
        const [x, y] = radarPoint(i, n, RADAR.r);
        return (
          <line
            key={row.competencyId}
            x1={RADAR.cx}
            y1={RADAR.cy}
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
        points={radarShape(rows.map((row) => row.needed))}
        fill="none"
        strokeWidth="2.5"
        strokeLinejoin="round"
        className="stroke-score-fill"
      />
      {rows.map((row, i) => {
        const [x, y] = radarPoint(i, n, (row.needed / RADAR.levels) * RADAR.r);
        return <rect key={row.competencyId} x={x - 3.5} y={y - 3.5} width="7" height="7" className="fill-score-fill" />;
      })}
      {rows.map((row, i) => {
        if (row.claimed <= row.proven) return null;
        const [x, y] = radarPoint(i, n, (row.claimed / RADAR.levels) * RADAR.r);
        return (
          <circle key={row.competencyId} cx={x} cy={y} r="4" strokeWidth="2" className="fill-surface stroke-claim-b" />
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
          className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <title>{row.name}</title>
          {/* Logical anchors would flip with the page's direction; the chart's geometry does not. */}
          <text textAnchor={anchor} direction="ltr" fontSize="13" className="fill-text">
            {lines.map((line, at) => (
              <tspan key={`${at}:${line}`} x={x} y={first + at * 16}>
                {/* A line break is a word break: without the space, the text reads "inproduction". */}
                {at < lines.length - 1 ? `${line} ` : line}
              </tspan>
            ))}
          </text>
        </g>
      ))}
    </svg>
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
    onRequest && (
      <Button
        className="mb-2.5"
        aria-label={t('againstNeed.requestFor', { name: row.name })}
        onClick={() => onRequest(row.competencyId)}
      >
        {t('againstNeed.request')}
      </Button>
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
            {unseen.length > 0 && (
              <ul className="flex flex-col">
                {unseen.map((row) => (
                  <li
                    key={row.competencyId}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-2.5"
                  >
                    <span className="min-w-0 flex-1 basis-60">
                      <span className="block text-body font-bold text-text">{row.name}</span>
                      <span className="block pb-2.5 text-meta text-text-2">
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
            <h3 className="pb-2.5 text-card text-text">{t('againstNeed.summary', { meets, count: rows.length })}</h3>
            <ul>
              {rows.map((row) => (
                <li key={row.competencyId} className="border-t border-border">
                  <NeedVsProvenBar
                    covered
                    name={row.name}
                    proven={row.proven}
                    claimed={row.claimed}
                    needed={row.needed}
                    levelLabel={(v) => t('score.level', v)}
                    barLabel={(v) => t('againstNeed.bar', { ...v, name: row.name })}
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
          </div>
        )}
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-meta text-text-2">
          <li className="inline-flex items-center gap-2">
            <span aria-hidden="true" className={`score-covered ${swatch}`} />
            {t('againstNeed.legendProven')}
          </li>
          <li className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="w-4.5 border-t-3 border-score-fill" />
            {t('againstNeed.legendNeeded')}
          </li>
          <li className="inline-flex items-center gap-2">
            <span aria-hidden="true" className={`score-hatch ${swatch}`} />
            {t('againstNeed.legendClaimed')}
          </li>
        </ul>
        <p className="border-t border-border pt-3 text-meta text-text-2">
          {t('againstNeed.footnote')}
          {closing > 0 &&
            ` ${t(closing === gaps ? 'againstNeed.gapsClose' : 'againstNeed.gapsCloseSome', { gaps, closing })}`}
        </p>
      </section>
    </Card>
  );
}
