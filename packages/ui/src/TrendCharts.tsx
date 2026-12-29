// The console's month-by-month charts (AIV-P2-222): a line, bars around a zero line, and a waterfall, drawn in SVG and CSS
// from the tokens, with no chart library. Lengths are percentages, so text keeps its size at any width; a chart too wide
// for a phone scrolls inside itself. Marks have borders, so they survive forced colours. Nothing here animates.

import { useId, type ReactNode } from 'react';
import { cx } from './cx.ts';

/** Turns a value into the text a person reads ("AED 107,900"). */
type Format = (value: number) => string;
export type Period = { key: string; label: string };

/** Where zero and every value sit, as a percentage from the top. The scale always holds zero, so no length misleads. */
function scale(values: number[]) {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const span = high - low || 1;
  const top = (value: number) => ((high - value) / span) * 100;
  return { low, high, top: high === low ? () => 100 : top };
}

/** About five round values around the data. Whole numbers (money in minor units, counts) never get a fraction. */
function ticks(values: number[]): number[] {
  if (values.length === 0) return [];
  const { low, high } = scale(values);
  if (low === high) return [0];
  const raw = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 5, 10].map((m) => m * power).find((m) => m >= raw) ?? raw;
  if (values.every(Number.isInteger)) step = Math.max(1, step);
  const from = Math.floor(low / step);
  return Array.from({ length: Math.ceil(high / step) - from + 1 }, (_, i) => (from + i) * step);
}

type ColumnProps = {
  /** The period and its figures in words: the control's name, the hover text and what a screen reader hears. */
  text: string;
  name: string;
  checked: boolean;
  /** Without it the column is plain content. */
  onSelect: (() => void) | undefined;
  children: ReactNode;
};

/** One period of a chart. A selectable one is a native radio, so arrows, Tab and a screen reader work by themselves. */
function Column({ text, name, checked, onSelect, children }: ColumnProps) {
  if (!onSelect)
    return (
      <div title={text} className="relative flex min-w-7 flex-1 basis-0 flex-col">
        <span className="sr-only start-px">{text}</span>
        {children}
      </div>
    );
  return (
    <label
      title={text}
      className="relative flex min-w-9 flex-1 basis-0 cursor-pointer flex-col pointer-coarse:min-w-11"
    >
      <input
        type="radio"
        name={name}
        aria-label={text}
        checked={checked}
        onChange={onSelect}
        className="peer sr-only start-px"
      />
      {/* The mark of the chosen period is a frame and a bold, underlined label, never colour alone. */}
      <span
        aria-hidden="true"
        data-selected={checked || undefined}
        className={cx(
          'pointer-events-none absolute inset-0 rounded-control peer-focus-visible:outline-3 peer-focus-visible:outline-focus peer-focus-visible:-outline-offset-3 peer-focus-visible:outline-solid',
          checked && 'border-2 border-text bg-action-subtle/40',
        )}
      />
      {children}
    </label>
  );
}

/** Scrolls sideways inside itself, starting at the latest period (the reversed row), so the page never scrolls. */
function Scroller({ children }: { children: ReactNode }) {
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable area must be reachable by keyboard
    <div tabIndex={0} className="flex min-w-0 flex-1 flex-row-reverse overflow-x-auto">
      <div className="w-full min-w-fit flex-none">{children}</div>
    </div>
  );
}

const periodLabel = (checked: boolean) =>
  cx(
    'relative py-1 text-center text-chip wrap-anywhere',
    checked ? 'font-bold text-text underline' : 'font-normal text-text-3',
  );

export type LineChartProps = {
  /** What the chart shows, for a screen reader. */
  label: string;
  periods: Period[];
  /** Two at most. A null value is a gap in the line, never 0. */
  series: { name: string; tone: 'action' | 'neutral'; dashed?: boolean; values: (number | null)[] }[];
  format: Format;
  /** What a period with no value says ("Not yet available"). */
  missing: string;
  /** With both, a person can pick a period; the page shows its figures. */
  selected?: string;
  onSelect?: (key: string) => void;
  /** The words of the control that opens the numbers as a table. */
  numbersLabel: string;
};
const blank = '\u00A0';
const tones = { action: 'text-action', neutral: 'text-text-2' };
const markers = ['rounded-full', 'rounded-none'];

export function LineChart({
  label,
  periods,
  series,
  format,
  missing,
  selected,
  onSelect,
  numbersLabel,
}: LineChartProps) {
  const name = useId();
  const pick = selected === undefined ? undefined : onSelect;
  const shown = ticks(series.flatMap(({ values }) => values.filter((v) => v !== null)));
  const { top } = scale(shown);
  const say = (value: number | null | undefined) => (typeof value === 'number' ? format(value) : missing);
  // More than twelve labels do not fit: every nth, counted back from the latest.
  const every = Math.ceil(periods.length / 12);
  const x = (i: number) => ((i + 0.5) / periods.length) * 100;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-text-2">
          {series.map((line, s) => (
            <li key={line.name} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={cx('inline-flex items-center', tones[line.tone])}>
                <span className={cx('w-3 border-t-2 border-current', line.dashed && 'border-dashed')} />
                <span className={cx('size-2 border-4 border-current', markers[s])} />
                <span className={cx('w-3 border-t-2 border-current', line.dashed && 'border-dashed')} />
              </span>
              {line.name}
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <div aria-hidden="true" className="flex-none py-2 text-end text-chip font-normal text-text-3 tabular-nums">
          <div className="relative h-52">
            {shown.map((tick) => (
              <span key={tick}>
                {/* Holds the column as wide as the longest label. */}
                <span className="invisible block h-0 whitespace-nowrap">{format(tick)}</span>
                <span className="absolute end-0 -translate-y-1/2 whitespace-nowrap" style={{ top: `${top(tick)}%` }}>
                  {format(tick)}
                </span>
              </span>
            ))}
          </div>
        </div>
        <Scroller>
          <div role={pick ? 'radiogroup' : 'group'} aria-label={label} className="relative flex items-stretch py-2">
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2 h-52">
              {shown.map((tick) => (
                <span
                  key={tick}
                  className={cx('absolute inset-x-0 border-t', tick === 0 ? 'border-border-strong' : 'border-border')}
                  style={{ top: `${top(tick)}%` }}
                />
              ))}
            </div>
            {periods.map((period, i) => (
              <Column
                key={period.key}
                name={name}
                checked={selected === period.key}
                onSelect={pick && (() => pick(period.key))}
                text={`${period.label}: ${series.map((l) => `${l.name} ${say(l.values[i])}`).join(', ')}`}
              >
                <span className="h-52" />
                <span aria-hidden="true" className={periodLabel(selected === period.key)}>
                  {(periods.length - 1 - i) % every === 0 ? period.label : blank}
                </span>
              </Column>
            ))}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2 h-52">
              {series.map((line, s) => (
                <div key={line.name} className={cx('absolute inset-0', tones[line.tone])}>
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 size-full overflow-visible rtl:-scale-x-100"
                  >
                    <path
                      data-series={s}
                      // A null starts a new stroke: a gap, never a line down to zero.
                      d={periods
                        .map((_, i) => {
                          const value = line.values[i];
                          if (typeof value !== 'number') return '';
                          return `${typeof line.values[i - 1] === 'number' ? 'L' : 'M'}${x(i)} ${top(value)}`;
                        })
                        .join('')}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinejoin="round"
                      strokeDasharray={line.dashed ? '6 4' : undefined}
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  {/* Round for the first series, square for the second: told apart without colour. */}
                  {periods.map((period, i) => {
                    const value = line.values[i];
                    return typeof value === 'number' ? (
                      <span
                        key={period.key}
                        data-point={s}
                        className={cx(
                          'absolute -translate-x-1/2 -translate-y-1/2 border-current rtl:translate-x-1/2',
                          selected === period.key ? 'size-3 border-6' : 'size-2 border-4',
                          markers[s],
                        )}
                        style={{ insetInlineStart: `${x(i)}%`, top: `${top(value)}%` }}
                      />
                    ) : null;
                  })}
                </div>
              ))}
            </div>
          </div>
        </Scroller>
      </div>
      <details>
        <summary className="min-h-11 cursor-pointer py-3 text-label text-action-text">{numbersLabel}</summary>
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- wide figures scroll, so the area takes focus */}
        <div tabIndex={0} className="overflow-x-auto">
          <table aria-label={label} className="w-full border-collapse text-meta">
            <thead>
              <tr>
                <td>{blank}</td>
                {series.map((line) => (
                  <th key={line.name} scope="col" className="px-2 py-1 text-end text-text-2">
                    {line.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {periods.map((period, i) => (
                <tr key={period.key} className="border-t border-border">
                  <th scope="row" className="py-1 pe-2 text-start font-normal">
                    {period.label}
                  </th>
                  {series.map((line) => (
                    <td key={line.name} className="px-2 py-1 text-end whitespace-nowrap tabular-nums">
                      {say(line.values[i])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export type PeriodBarsProps = {
  label: string;
  /** Below zero, a bar hangs under the zero line. Null draws no bar and reads as its own `missing`, else the chart's. */
  bars: (Period & { value: number | null; missing?: string | undefined })[];
  format: Format;
  /** What a period with no value says ("Not yet available"). */
  missing: string;
  selected?: string;
  onSelect?: (key: string) => void;
};
export function PeriodBars({ label, bars, format, missing, selected, onSelect }: PeriodBarsProps) {
  const name = useId();
  const pick = selected === undefined ? undefined : onSelect;
  const { top } = scale(bars.map((bar) => bar.value ?? 0));
  const zero = top(0);
  const say = (value: number | null, own = missing) => (value === null ? own : format(value));
  // Six columns have room for their own figure; more would overlap, so one line below reads the chosen or latest period.
  const roomy = bars.length <= 6;
  const read = bars.find((bar) => bar.key === selected) ?? bars.at(-1);
  if (bars.length === 0) return <p className="text-meta text-text-2">{missing}</p>;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex">
        <Scroller>
          <div role={pick ? 'radiogroup' : 'group'} aria-label={label} className="relative flex items-stretch">
            <span
              aria-hidden="true"
              data-zero
              className="pointer-events-none absolute inset-x-0 border-t border-text-3"
              style={{ top: `calc(var(--spacing) * ${10 + (40 * zero) / 100})` }}
            />
            {bars.map((bar) => (
              <Column
                key={bar.key}
                name={name}
                checked={selected === bar.key}
                onSelect={pick && (() => pick(bar.key))}
                text={`${bar.label}: ${say(bar.value, bar.missing)}`}
              >
                {/* 10 units above and below the 40-unit plot hold the figures. */}
                <span aria-hidden="true" className="relative block h-60">
                  <span className="absolute inset-x-1 top-10 h-40">
                    {bar.value === null ? (
                      <span
                        data-missing
                        className="absolute inset-x-0 -translate-y-1/2 border-t-2 border-dashed border-text-3"
                        style={{ top: `${zero}%` }}
                      />
                    ) : (
                      <span
                        data-bar={bar.key}
                        className={cx(
                          'absolute inset-x-0 mx-auto min-h-0.5 max-w-11 border',
                          bar.value < 0
                            ? 'rounded-b-md border-data-amber bg-data-amber'
                            : 'rounded-t-md border-action bg-action',
                        )}
                        style={{
                          top: `${top(Math.max(bar.value, 0))}%`,
                          height: `${Math.abs(top(bar.value) - zero)}%`,
                        }}
                      />
                    )}
                    {roomy && (
                      <span
                        className={cx(
                          'absolute inset-x-0 text-center text-chip wrap-anywhere text-text tabular-nums',
                          bar.value !== null && bar.value < 0 ? 'pt-1' : '-translate-y-full pb-1',
                        )}
                        style={{ top: `${top(bar.value ?? 0)}%` }}
                      >
                        {say(bar.value, bar.missing)}
                      </span>
                    )}
                  </span>
                </span>
                <span aria-hidden="true" className={periodLabel(selected === bar.key)}>
                  {bar.label}
                </span>
              </Column>
            ))}
          </div>
        </Scroller>
      </div>
      {!roomy && read && (
        <p aria-hidden="true" className="text-meta text-text-2">
          {`${read.label}: `}
          <b className="text-text tabular-nums">{say(read.value, read.missing)}</b>
        </p>
      )}
      {!roomy && bars.some((bar) => bar.value === null) && (
        <p aria-hidden="true" className="flex items-center gap-2 text-meta text-text-2">
          <span className="w-4 border-t-2 border-dashed border-text-3" />
          {missing}
        </p>
      )}
    </div>
  );
}

export type WaterfallProps = {
  label: string;
  /** `total` stands on the ground; `change` hangs from where the last step ended. */
  steps: { key: string; label: string; value: number; kind: 'total' | 'change' }[];
  format: Format;
};
const plus = '+';

export function Waterfall({ label, steps, format }: WaterfallProps) {
  const spans = steps.reduce<(WaterfallProps['steps'][number] & { from: number; to: number })[]>((done, step) => {
    const from = step.kind === 'total' ? 0 : (done.at(-1)?.to ?? 0);
    done.push({ ...step, from, to: from + step.value });
    return done;
  }, []);
  const { top } = scale(spans.flatMap(({ from, to }) => [from, to]));
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- many steps scroll on a phone, so the area takes focus
    <div tabIndex={0} className="min-w-0 overflow-x-auto">
      <ul aria-label={label} className="relative flex min-w-fit items-stretch">
        <li
          aria-hidden="true"
          data-zero
          className="pointer-events-none absolute inset-x-0 border-t border-text-3"
          style={{ top: `calc(var(--spacing) * ${12 + (44 * top(0)) / 100})` }}
        />
        {spans.map(({ key, label: name, value, kind, from, to }) => {
          const change = kind === 'change' && value !== 0;
          return (
            <li key={key} className="flex min-w-18 flex-1 basis-0 flex-col">
              {/* 12 units above the 44-unit plot hold the figure of the tallest step. */}
              <span className="relative mt-12 block h-44">
                <span
                  aria-hidden="true"
                  data-step={key}
                  className={cx(
                    'absolute inset-x-2 min-h-0.5 rounded-xs border',
                    kind === 'total'
                      ? 'border-text bg-text'
                      : value < 0
                        ? 'border-data-amber bg-data-amber'
                        : 'border-action bg-action',
                  )}
                  style={{ top: `${top(Math.max(from, to))}%`, height: `${Math.abs(top(from) - top(to))}%` }}
                />
                <span
                  className="absolute inset-x-0 -translate-y-full pb-1 text-center text-chip wrap-anywhere text-text tabular-nums"
                  style={{ top: `${top(Math.max(from, to))}%` }}
                >
                  {change && (
                    <svg
                      aria-hidden="true"
                      data-direction={value > 0 ? 'up' : 'down'}
                      viewBox="0 0 8 8"
                      className="me-0.5 inline size-2 fill-current"
                    >
                      <path d={value > 0 ? 'M4 0 8 8H0Z' : 'M0 0H8L4 8Z'} />
                    </svg>
                  )}
                  {change && value > 0 && !format(value).startsWith('+') && <span className="sr-only">{plus}</span>}
                  {format(value)}
                </span>
              </span>
              {/* Below the plot, clear of a step that goes under zero. */}
              <span className="px-1 pt-7 text-center text-chip font-normal wrap-break-word text-text-2">{name}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
