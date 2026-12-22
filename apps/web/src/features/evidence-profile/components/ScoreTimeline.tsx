'use client';

import type { Strength } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { Card, CheckIcon, Chip } from '@credalent/ui';
import { useEffect, useRef, useState } from 'react';
import type { HistoryView } from '../domain/history.ts';
import { icon } from './icon.tsx';
import { AboveRange } from './ScoreHistory.tsx';

// Candidate profile redesign, board 5.2c (docs/01-design/artboards/CandidateNew.dc.html): "How the score got here", the
// line of the backed score over time, one step to pick for why, and the picked step's words. It reads the same history
// as "Interview history and score changes" (AIV-P1-046), which it replaces on this page (ScoreHistory stays on the
// interview's audit trail). Deviations, each for the data or a rule:
// - the steps are the history's: one per stored result that moved the score and one per interview, so the board's
//   "Show the 8 re-checks that changed nothing" has nothing to show (a re-assessment that changed nothing is not listed;
//   the audit log keeps every one);
// - no "Shortlist line 70": no shortlist threshold exists, and Credalent draws none (a person decides, AGENTS.md 1.5);
// - a step's detail is the history's own words (the cause, or each rated competency and its note), not the board's
//   sentences, and its source is one of three: the CV, evidence mapped to the scoring guide, the interviewer's scorecard;
// - the score is the backed score, "0 → 85" of 100, never the claim range; the last point is drawn with the ink fill,
//   not the highlighter, which marks cited evidence (DESIGN.md);
// - the date carries its year ("14 November 2026"), the catalogue's one date format;
// - the first step reads "CV read" and "Source: the CV" only at a backed score of 0 (a CV is a claim, AGENTS.md 1.6); a first
//   assessment that already backs points is "First assessment", sourced to the evidence mapped to the scoring guide;
// - a step's change is in ink, not green or orange: the detail chip carries the tone with its icon and words;
// - AIV-P1-472: an interview step that lifted the backed score above the earlier "up to" says why (AboveRange), which
//   the board does not draw.

const check = <CheckIcon className="size-3.5 shrink-0" />;
const info = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v6M12 7.5v.5" />
  </>,
);
const doc = icon(
  <>
    <path d="M6 3h8l4 4v14H6z" />
    <path d="M14 3v4h4M9 13h6M9 17h4" />
  </>,
);
const link = icon(
  <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
);
const chat = icon(
  <>
    <path d="M4 5h16v11H9l-5 4z" />
    <path d="M8 9h8M8 12h5" />
  </>,
);

/** A step's column, so chart point i sits over step i; the chart is never narrower than this. */
const COLUMN = 104;
const MIN_W = 1000;
const H = 170;
/** A score's height in the chart: 0 at the baseline, 100 at the top. */
const yOf = (score: number) => 150 - score * 1.15;

export function ScoreTimeline({ steps, headingId }: { steps: HistoryView; headingId: string }) {
  const t = useTranslations('candidateProfile.history');
  const tTime = useTranslations('candidateProfile.history.timeline');
  const tEvidence = useTranslations('evidence');
  const tInterviews = useTranslations('interviews');
  // The history is newest first; the line runs from the first step to the last.
  const ordered = steps.toReversed();
  const [picked, setPicked] = useState(ordered.length - 1);
  // A long history opens on its newest step.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, []);
  const at = Math.min(picked, ordered.length - 1);
  const strength = (value: Strength | null) => tEvidence(`strength.${value ?? 'none'}`);
  const first = ordered[0];
  const last = ordered.at(-1);
  if (!first || !last) return null;
  const from = first.from ?? first.to;
  const days = Math.round((new Date(last.at).getTime() - new Date(first.at).getTime()) / 86_400_000);
  const title = (step: (typeof ordered)[number]) =>
    step.kind === 'interview'
      ? step.round
        ? (step.round.roundName ?? tInterviews('roundNumber', { n: step.round.round }))
        : t('interview')
      : step.from === null
        ? tTime(step.to === 0 ? 'start' : 'first')
        : tTime('evidence');
  const delta = (step: (typeof ordered)[number]) => (step.from === null ? null : step.to - step.from);
  const width = Math.max(MIN_W, ordered.length * COLUMN);
  const x = (i: number) => ((i + 0.5) * width) / ordered.length;
  const pointsOf = ordered.map((step, i) => `${x(i)},${yOf(step.to)}`);
  const current = ordered[at];
  if (!current) return null;
  const change = delta(current);
  return (
    <Card>
      <section aria-labelledby={headingId} className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 id={headingId} tabIndex={-1} className="scroll-mt-6 font-display text-section text-text">
              {tTime('title')}
            </h2>
          </div>
          <p className="flex items-baseline gap-2.5">
            {/* One assessment has no change to draw: its score and date (no "63 → 63 on one day"). */}
            <span className="font-display text-title font-bold text-text tabular-nums">
              {ordered.length === 1 ? last.to : tTime('range', { from, to: last.to })}
            </span>
            <span className="text-meta text-text-2">
              {ordered.length === 1 ? tTime('on', { at: new Date(last.at) }) : tTime('span', { days })}
            </span>
          </p>
        </div>
        {/* Chart and steps share one scroller. The padding keeps a step's focus ring clear of its clip. */}
        <div ref={scroller} className="overflow-x-auto pt-2">
          <div style={{ minWidth: ordered.length * COLUMN }}>
            <svg
              viewBox={`0 0 ${width} ${H}`}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG chart has no HTML tag; ARIA img names it
              role="img"
              aria-label={tTime('chart', { scores: ordered.map((step) => step.to).join(', ') })}
              className="block h-auto w-full"
            >
              {[0, 50, 100].map((score) => (
                <g key={score}>
                  <line x1="40" x2={width} y1={yOf(score)} y2={yOf(score)} strokeWidth="1" className="stroke-border" />
                  <text x="32" y={yOf(score) + 4} textAnchor="end" fontSize="11" className="fill-text-3">
                    {score}
                  </text>
                </g>
              ))}
              <polyline points={pointsOf.join(' ')} fill="none" strokeWidth="2.5" className="stroke-score-fill" />
              {ordered.map((step, i) => (
                <g key={`${i}:${step.at}`}>
                  <circle
                    cx={x(i)}
                    cy={yOf(step.to)}
                    r={i === ordered.length - 1 ? 7 : 5}
                    strokeWidth="2"
                    className={i === at ? 'fill-score-fill stroke-score-fill' : 'fill-surface stroke-score-fill'}
                  />
                  <text
                    x={x(i)}
                    y={yOf(step.to) - 12}
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="700"
                    className="fill-text"
                  >
                    {step.to}
                  </text>
                </g>
              ))}
            </svg>
            <ol
              aria-label={tTime('steps')}
              className="grid"
              style={{ gridTemplateColumns: `repeat(${ordered.length}, minmax(0, 1fr))` }}
            >
              {ordered.map((step, i) => {
                const d = delta(step);
                return (
                  <li key={`${i}:${step.at}`} className="flex justify-center">
                    <button
                      type="button"
                      aria-pressed={i === at}
                      onClick={() => setPicked(i)}
                      className="flex min-h-11 min-w-0 cursor-pointer flex-col items-center gap-0.5 rounded-card px-1 pb-2 text-center text-text"
                    >
                      <span
                        className={`mb-1 grid size-10 place-items-center rounded-full border-2 border-score-fill ${
                          i === at ? 'bg-panel text-on-panel' : 'bg-surface'
                        }`}
                      >
                        {step.kind === 'interview' ? chat : step.from === null && step.to === 0 ? doc : link}
                      </span>
                      <span className="text-meta text-text-2">{tTime('on', { at: new Date(step.at) })}</span>
                      <b className="text-body">{title(step)}</b>
                      <span className="text-meta font-bold text-text tabular-nums">
                        {d === null
                          ? tTime('startWord')
                          : d === 0
                            ? tTime('flat')
                            : d > 0
                              ? tTime('up', { n: d })
                              : tTime('down', { n: -d })}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
        <Card tone="inset" contentClassName="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
            <b className="text-card text-text">
              {tTime('stepTitle', { title: title(current), date: tTime('on', { at: new Date(current.at) }) })}
            </b>
            <span className="font-display text-section font-bold text-text tabular-nums">
              {tTime('range', { from: current.from ?? 0, to: current.to })}
            </span>
            {/* Status colour always travels with an icon and words. */}
            <Chip
              tone={change === null || change === 0 ? 'neutral' : change > 0 ? 'ok' : 'warn'}
              icon={change === null || change === 0 ? info : change > 0 ? check : info}
            >
              {change === null
                ? tTime('chipStart')
                : change === 0
                  ? tTime('chipFlat')
                  : change > 0
                    ? tTime('chipUp', { n: change })
                    : tTime('chipDown', { n: -change })}
            </Chip>
          </div>
          <ul className="flex list-disc flex-col gap-1 ps-4.5 text-body text-text">
            {current.kind === 'assessed' ? (
              <li>
                {current.from === null
                  ? tTime(current.to === 0 ? 'firstLine' : 'firstLineBacked')
                  : current.cause
                    ? t(`cause.${current.cause}`)
                    : t('assessed')}
              </li>
            ) : (
              current.changes.map((c, j) => (
                <li key={j}>
                  {c.from === c.to
                    ? t('noChange', { name: c.name ?? t('unknownCompetency') })
                    : t('change', {
                        name: c.name ?? t('unknownCompetency'),
                        from: strength(c.from),
                        to: strength(c.to),
                      })}
                  {c.note && <> {c.note}</>}
                </li>
              ))
            )}
          </ul>
          {current.kind === 'interview' && <AboveRange step={current} />}
          <span className="text-meta text-text-2">
            {current.kind === 'interview'
              ? tTime('sourceScorecard')
              : current.from === null && current.to === 0
                ? tTime('sourceCv')
                : tTime('sourceEvidence')}
          </span>
        </Card>
      </section>
    </Card>
  );
}
