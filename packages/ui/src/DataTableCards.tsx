'use client';

import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import { Skeleton } from './Skeleton.tsx';
import { Checkbox } from './Checkbox.tsx';
import { Label } from './Field.tsx';
import { Select } from './Select.tsx';
import { ValueBasis, type ValueBasisKind } from './ValueBasis.tsx';

/** Stacked-card mode of `DataTable` (AIV-P1-357); see `DataTableProps.stackBelow`. */
export type DataTableStack = {
  /** Id of the column shown as the card's heading; a link in it covers the whole card. */
  title: string;
  /** Id of the column shown as the card's action (a button or link of at least 44 px), after the labelled lines. */
  action?: string;
  /** Name the sort control (shown when a column is sortable) and its two directions, from i18n. */
  sortLabel: string;
  ascendingLabel: string;
  descendingLabel: string;
};

type Sort = { columnId: string; direction: 'ascending' | 'descending' };

type Column<Row> = {
  id: string;
  header: string;
  cell: (row: Row) => ReactNode;
  sortable?: boolean | undefined;
  basis?: { kind: ValueBasisKind; label: string } | undefined;
};

type Props<Row> = {
  renderDetails?: ((row: Row) => ReactNode) | undefined;
  plainRows?: boolean | undefined;
  columns: Column<Row>[];
  stack: DataTableStack;
  /** Consecutive rows with the same group key (null: not grouped), as DataTable builds them. */
  runs: { key: string | null; rows: Row[] }[];
  heading: ((row: Row) => ReactNode) | undefined;
  getRowId: (row: Row) => string;
  rowCount: number;
  sort: Sort | undefined;
  onSortChange: ((sort: Sort) => void) | undefined;
  select:
    | {
        all: { checked: boolean; indeterminate: boolean; label: string; onChange: () => void };
        isSelected: (id: string) => boolean;
        toggle: (id: string) => void;
        rowLabel: (row: Row) => string;
        isSelectable?: ((row: Row) => boolean) | undefined;
      }
    | undefined;
  /** Replaces the cards: the empty, error or loading state. */
  state: { kind: 'skeleton' } | { kind: 'node'; node: ReactNode } | undefined;
};

const hasContent = (node: ReactNode) => node !== null && node !== undefined && node !== false && node !== '';

/**
 * One card per row in a list: the heading column, a labelled line for each other column, then the action. Only one
 * of table and cards is in the DOM, so nothing is read twice. A link in the heading is stretched over the card
 * (the card is its positioning box); other controls sit above it.
 */
export function DataTableCards<Row>({
  renderDetails,
  plainRows,
  columns,
  stack,
  runs,
  heading,
  getRowId,
  rowCount,
  sort,
  onSortChange,
  select,
  state,
}: Props<Row>) {
  const titleColumn = columns.find((c) => c.id === stack.title);
  const actionColumn = columns.find((c) => c.id === stack.action);
  const lines = columns.filter((c) => c !== titleColumn && c !== actionColumn);
  const sortable = onSortChange ? columns.filter((c) => c.sortable) : [];
  const sortId = 'datatable-card-sort';
  const controls = state === undefined && rowCount > 0 && (select || sortable.length > 0);

  return (
    <div className="flex flex-col">
      {controls && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-surface-subtle px-3 py-2">
          {select && (
            <Checkbox
              checked={select.all.checked}
              ref={(input) => {
                if (input) input.indeterminate = select.all.indeterminate;
              }}
              onChange={select.all.onChange}
              label={<span className="text-meta font-bold">{select.all.label}</span>}
            />
          )}
          {sortable.length > 0 && onSortChange && (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Label htmlFor={sortId} className="shrink-0 text-meta font-bold text-text-2">
                {stack.sortLabel}
              </Label>
              <Select
                id={sortId}
                value={sort ? `${sort.columnId}:${sort.direction}` : ''}
                onChange={(event) => {
                  const [columnId, direction] = event.target.value.split(':');
                  if (columnId && (direction === 'ascending' || direction === 'descending'))
                    onSortChange({ columnId, direction });
                }}
              >
                {!sort && (
                  <option value="" disabled>
                    {stack.sortLabel}
                  </option>
                )}
                {sortable.flatMap((c) =>
                  (['ascending', 'descending'] as const).map((direction) => (
                    <option key={`${c.id}:${direction}`} value={`${c.id}:${direction}`}>
                      {`${c.header} (${direction === 'ascending' ? stack.ascendingLabel : stack.descendingLabel})`}
                    </option>
                  )),
                )}
              </Select>
            </div>
          )}
        </div>
      )}
      {state?.kind === 'node' && <div className="px-3 py-6 text-center">{state.node}</div>}
      {state?.kind === 'skeleton' && (
        <ul className="m-0 list-none p-0">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="flex flex-col gap-2 border-b border-border p-3">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4" />
              <Skeleton className="h-4" />
            </li>
          ))}
        </ul>
      )}
      {state === undefined &&
        runs.map(({ key, rows }, i) => (
          <ul key={`${key ?? 'rows'}-${i}`} className="m-0 list-none p-0">
            {key !== null && heading && rows[0] !== undefined && (
              <li className="border-b border-border bg-surface-subtle px-3 py-2.5 text-meta font-bold text-text">
                {heading(rows[0])}
              </li>
            )}
            {rows.map((row) => {
              const id = getRowId(row);
              const action = actionColumn?.cell(row);
              return (
                <li
                  key={id}
                  data-card=""
                  className={cx(
                    'relative flex flex-col gap-2 border-b border-border p-3',
                    !plainRows && 'has-checked:bg-surface-subtle',
                  )}
                >
                  <div className="flex items-start gap-2">
                    {select && (select.isSelectable?.(row) ?? true) && (
                      // Above the stretched link, so ticking a card never opens it.
                      <Checkbox
                        checked={select.isSelected(id)}
                        onChange={() => select.toggle(id)}
                        label={<span className="sr-only">{select.rowLabel(row)}</span>}
                        className="relative z-10 shrink-0 justify-center"
                      />
                    )}
                    {/* shortcut: only a heading link that is the cell's first element is stretched; other links and buttons in it stay above it. */}
                    <div className="min-w-0 flex-1 [&>a:first-child]:after:absolute [&>a:first-child]:after:inset-0 [&_a:not(:first-child)]:relative [&_a:not(:first-child)]:z-10 [&_button]:relative [&_button]:z-10">
                      {titleColumn?.cell(row)}
                    </div>
                  </div>
                  <dl className="m-0 flex flex-col gap-y-1.5 text-meta [&_a]:relative [&_a]:z-10 [&_button]:relative [&_button]:z-10">
                    {lines.map((column) => {
                      const value = column.cell(row);
                      if (!hasContent(value)) return null;
                      return (
                        <div key={column.id} className="grid grid-cols-5 items-start gap-x-3">
                          <dt className="col-span-2 flex flex-wrap items-center gap-1.5 font-bold text-text-2">
                            {column.header}
                            {column.basis && <ValueBasis basis={column.basis.kind} label={column.basis.label} />}
                          </dt>
                          <dd className="col-span-3 m-0 min-w-0 text-text">{value}</dd>
                        </div>
                      );
                    })}
                  </dl>
                  {renderDetails?.(row)}
                  {hasContent(action) && (
                    <div
                      data-card-action=""
                      className="relative z-10 flex [&_a]:min-h-11 [&_a]:justify-center [&_button]:min-h-11 [&_button]:justify-center"
                    >
                      {action}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
    </div>
  );
}
