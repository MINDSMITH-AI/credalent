// Credalent Blue numeric charts: Mix (.cr-mix and .cr-key), Vbar (.cr-vbar) and Pipeline (.cr-pipe). Values arrive as
// props, already counted; nothing here computes a score. Each states its numbers in words, so colour is never the only
// signal, and the card that holds it states their basis once (AGENTS.md 1.7, DESIGN.md "Value basis").

import { cx } from './cx.ts';

/** A wrong number must never reach a recruiter: loud in development, a plain "unavailable" in production (as ScoreBar). */
function refuse(component: string, unavailableLabel: string) {
  if (process.env['NODE_ENV'] !== 'production') throw new Error(`${component}: values out of range`);
  return <span className="text-meta text-text-2">{unavailableLabel}</span>;
}

const count = (n: number) => Number.isInteger(n) && n >= 0;

export type MixProps = {
  /** How many scores (or competencies) are backed by evidence, rest on a claim, or are unknown. */
  backed: number;
  claim: number;
  unknown: number;
  /** The accessible name with the three counts: "96 backed, 54 claim, 34 unknown", from i18n. */
  label: string;
  /** "Backed by evidence", "Rests on a claim", "Unknown", from i18n. Leave out after the first Mix on a page. */
  keyLabels?: { backed: string; claim: string; unknown: string } | undefined;
  unavailableLabel: string;
};

const swatch = 'h-2 w-3.5 flex-none rounded-full';

export type ScoreKeyProps = {
  /** "Backed by evidence", "Rests on a claim", "Unknown", from i18n. */
  labels: { backed: string; claim: string; unknown: string };
  /** `column` stacks the three, as a table's corner cell does (R-Compare). */
  column?: boolean;
};

/** The `.cr-key` legend for score bars and rings: solid backed, hatched claim, empty track unknown. */
export function ScoreKey({ labels, column = false }: ScoreKeyProps) {
  return (
    <span className={cx('flex gap-x-4 gap-y-1 text-meta text-text-2', column ? 'flex-col' : 'flex-wrap')}>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className={cx(swatch, 'score-solid')} />
        {labels.backed}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className={cx(swatch, 'score-hatch')} />
        {labels.claim}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cx(swatch, 'score-track bg-score-track ring-1 ring-border-strong ring-inset')}
        />
        {labels.unknown}
      </span>
    </span>
  );
}

/** How a set splits into backed, claim and unknown, in one bar. A claim is always the hatch, never the solid fill. */
export function Mix({ backed, claim, unknown, label, keyLabels, unavailableLabel }: MixProps) {
  if (!(count(backed) && count(claim) && count(unknown))) return refuse('Mix', unavailableLabel);
  const segment = 'block h-full min-w-1.5 rounded-full';
  return (
    <span className="flex flex-col gap-2">
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a CSS-drawn bar, not an image file; ARIA img names it */}
      <span role="img" aria-label={label} className="flex h-3 gap-0.75">
        {backed > 0 && <span data-part="backed" className={cx(segment, 'score-solid')} style={{ flex: backed }} />}
        {claim > 0 && <span data-part="claimed" className={cx(segment, 'score-hatch')} style={{ flex: claim }} />}
        {/* Nothing counted yet reads as all unknown. */}
        {(unknown > 0 || backed + claim === 0) && (
          <span
            data-part="unknown"
            className={cx(segment, 'score-track bg-score-track')}
            style={{ flex: unknown || 1 }}
          />
        )}
      </span>
      {keyLabels && <ScoreKey labels={keyLabels} />}
    </span>
  );
}

export type VbarBar = {
  /** The column's label under the bar: "M", "Week 3", from i18n. */
  label: string;
  /** The value, 0 to `max`: the bar's height. */
  value: number;
  /** The value as printed above the bar ("52"), formatted by the caller. */
  text: string;
  /** `on`: the one that matters (score-fill); `ok`: a verified one (data-teal); `target`: an outline, the pass line. Otherwise the quiet track. */
  tone?: 'on' | 'ok' | 'target' | undefined;
};

export type VbarProps = {
  /** Up to four bars, in order: past values, the current one, then a target (the credalent-blue DataViz rule). */
  bars: VbarBar[];
  /** The value of a full-height bar. Defaults to 100. */
  max?: number | undefined;
  unavailableLabel: string;
};

const vbarTones = {
  on: 'score-track score-solid',
  ok: 'score-track bg-data-teal',
  target: 'border-2 border-text-2',
  none: 'score-track bg-score-track',
};

/** A small labelled bar chart. Every bar prints its number, so colour is never the only signal. */
export function Vbar({ bars, max = 100, unavailableLabel }: VbarProps) {
  if (!(max > 0 && bars.length <= 4 && bars.every((b) => b.value >= 0 && b.value <= max)))
    return refuse('Vbar', unavailableLabel);
  return (
    <ul className="flex h-30 items-end gap-3">
      {bars.map((bar, i) => (
        <li
          // oxlint-disable-next-line react/no-array-index-key -- bars are positional (days, weeks); labels may repeat
          key={i}
          className="flex h-full flex-1 flex-col items-center justify-end gap-1.5 text-chip font-normal text-text-3"
        >
          <b className="text-meta font-bold text-text tabular-nums">{bar.text}</b>
          <span
            aria-hidden="true"
            className={cx('block w-full max-w-11 rounded-t-md rounded-b-xs', vbarTones[bar.tone ?? 'none'])}
            style={{ height: `${(bar.value / max) * 100}%` }}
          />
          {bar.label}
        </li>
      ))}
    </ul>
  );
}

export type HbarRow = {
  /** The row's word, from i18n: "CVs received". */
  label: string;
  /** The value, 0 to `max`: the bar's length. */
  value: number;
  /** The value as printed at the end of the row, formatted by the caller. */
  text: string;
};

export type HbarProps = {
  rows: HbarRow[];
  /** The value of a full-length bar. */
  max: number;
  unavailableLabel: string;
};

/** Labelled horizontal bars in ink, each printing its number, so length is never the only signal (a bar of 0 draws no fill). */
export function Hbar({ rows, max, unavailableLabel }: HbarProps) {
  if (!(max > 0 && rows.every((r) => r.value >= 0 && r.value <= max))) return refuse('Hbar', unavailableLabel);
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row) => (
        <li key={row.label} className="flex items-center gap-2 text-meta">
          <span className="w-30 flex-none text-text-2">{row.label}</span>
          <span aria-hidden="true" className="h-2.5 min-w-0 flex-1 rounded-full bg-border">
            {/* A non-zero value keeps a visible sliver, so one CV in forty is not drawn as none. */}
            <span
              className="block h-full rounded-full bg-text-2"
              style={{ width: `${row.value > 0 ? Math.max(3, (row.value / max) * 100) : 0}%` }}
            />
          </span>
          <span className="w-8 flex-none text-end font-bold text-text tabular-nums">{row.text}</span>
        </li>
      ))}
    </ul>
  );
}

export type PipelineStage = {
  /** The stage: "Evidence checked", from i18n. */
  label: string;
  /** The count, formatted by the caller. */
  count: string;
  /** Spoken in place of a count that is not available (the dash), from i18n, e.g. "Not yet available". */
  countLabel?: string | undefined;
  /** The stage's page. shortcut: a plain <a>, so a full page load; take a link render prop when a caller needs client navigation. */
  href: string;
};

export type PipelineProps = {
  /** The stages in hiring order. */
  stages: PipelineStage[];
  /** The index of the current stage, drawn in brand-subtle and marked aria-current. */
  current?: number | undefined;
  /** The four-cell version inside a card; it never scrolls. */
  mini?: boolean | undefined;
};

/** Counts per hiring stage (`.cr-pipe`), each a link to that stage. */
export function Pipeline({ stages, current, mini }: PipelineProps) {
  return (
    <ol className={cx(mini ? 'grid grid-cols-4 gap-1.5' : 'flex gap-2 overflow-x-auto')}>
      {stages.map((stage, i) => (
        <li key={stage.href} className={cx('flex', !mini && 'min-w-30 flex-1')}>
          <a
            href={stage.href}
            aria-current={i === current ? 'step' : undefined}
            className={cx(
              'flex min-w-0 flex-1 flex-col gap-0.5 rounded-control no-underline',
              mini ? 'items-center px-1 py-2 text-center' : 'px-4 py-3',
              i === current ? 'bg-brand-subtle text-brand-text' : 'bg-surface-subtle text-text-2',
            )}
          >
            <b
              className={cx(
                'font-bold tracking-tight tabular-nums',
                mini ? 'text-card' : 'text-section',
                i !== current && 'text-text',
              )}
            >
              {stage.countLabel ? (
                <>
                  <span aria-hidden="true">{stage.count}</span>
                  <span className="sr-only">{stage.countLabel}</span>
                </>
              ) : (
                stage.count
              )}
            </b>{' '}
            <span className={cx(mini ? 'text-caption whitespace-nowrap' : 'text-meta')}>{stage.label}</span>
          </a>
        </li>
      ))}
    </ol>
  );
}
