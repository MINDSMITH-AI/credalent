import { cx } from './cx.ts';

/** AGENTS.md 1.7: every number states its basis. Metric components take `basis: ValueBasisKind` as a required prop. */
export type ValueBasisKind = 'observed' | 'baseline' | 'projection' | 'not-available';

// Credalent Blue .cr-basis: solid square, outlined square, dashed square, rule (10 px; the 1.5 px lines round to 2 px).
const markers: Record<ValueBasisKind, string> = {
  observed: 'size-2.5 rounded-xs bg-text',
  baseline: 'size-2.5 rounded-xs border-2 border-text-2',
  projection: 'size-2.5 rounded-xs border-2 border-dashed border-brand-text',
  'not-available': 'h-0 w-2.5 border-t-2 border-text-3',
};

export type ValueBasisProps = {
  basis: ValueBasisKind;
  /** The word for the basis, e.g. "Observed", from i18n. */
  label: string;
};

export function ValueBasis({ basis, label }: ValueBasisProps) {
  return (
    // A neutral .cr-chip holding the marker.
    <span className="inline-flex items-center gap-1.5 rounded-tag border border-border bg-surface-subtle px-2.25 py-1.25 text-chip whitespace-nowrap text-text-2">
      <span aria-hidden="true" className={cx('inline-block flex-none', markers[basis])} />
      {label}
    </span>
  );
}

const EM_DASH = '—';

/**
 * An empty number cell: an em dash, with the words for assistive technology. The basis is said once, in the column
 * header (`DataTableColumn.basis`) or the row note, so the cell stays quiet (AGENTS.md 1.7, DESIGN.md "Value basis").
 */
export function NotAvailable({ label }: { label: string }) {
  return (
    // `relative`: the sr-only label is absolute, and without a positioned parent it sits outside the table's scroll box,
    // where a cell far to the right of a narrow screen widens the whole page.
    <span className="relative text-text-3">
      <span aria-hidden="true">{EM_DASH}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
