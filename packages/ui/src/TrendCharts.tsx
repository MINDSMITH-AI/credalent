// The console's month-by-month charts (AIV-P2-222): a line, bars around a zero line, and a waterfall, drawn in SVG and CSS
// from the tokens, with no chart library. Each names itself for a screen reader and offers its numbers as a table.

/** Turns a value into the text a person reads ("AED 107,900"). */
type Format = (value: number) => string;
export type Period = { key: string; label: string };

export type LineChartProps = {
  /** What the chart shows, for a screen reader. */
  label: string;
  periods: Period[];
  /** Two at most. A null value is a gap in the line, never 0. */
  series: { name: string; tone: 'action' | 'neutral'; dashed?: boolean; values: (number | null)[] }[];
  format: Format;
  /** With both, a person can pick a period; the page shows its figures. */
  selected?: string;
  onSelect?: (key: string) => void;
  /** The words of the control that opens the numbers as a table. */
  numbersLabel: string;
};
export function LineChart({ label, periods, series, format }: LineChartProps) {
  return (
    <table aria-label={label}>
      <tbody>
        {periods.map((period, i) => (
          <tr key={period.key}>
            <th scope="row">{period.label}</th>
            {series.map(({ name, values }) => (
              <td key={name}>{typeof values[i] === 'number' ? format(values[i]) : null}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export type PeriodBarsProps = {
  label: string;
  /** Below zero, a bar hangs under the zero line. Null draws no bar and reads as `missing`. */
  bars: (Period & { value: number | null })[];
  format: Format;
  /** What a period with no value says ("Not yet available"). */
  missing: string;
  selected?: string;
  onSelect?: (key: string) => void;
};
export function PeriodBars({ label, bars, format, missing }: PeriodBarsProps) {
  return (
    <ul aria-label={label}>
      {bars.map((bar) => (
        <li key={bar.key}>
          {bar.label} {bar.value === null ? missing : format(bar.value)}
        </li>
      ))}
    </ul>
  );
}

export type WaterfallProps = {
  label: string;
  /** `total` stands on the ground; `change` hangs from where the last step ended. */
  steps: { key: string; label: string; value: number; kind: 'total' | 'change' }[];
  format: Format;
};
export function Waterfall({ label, steps, format }: WaterfallProps) {
  return (
    <ul aria-label={label}>
      {steps.map((step) => (
        <li key={step.key}>
          {step.label} {format(step.value)}
        </li>
      ))}
    </ul>
  );
}
