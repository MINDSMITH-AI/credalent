'use client';

import { Fragment, useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import { Skeleton } from './Skeleton.tsx';
import { Checkbox } from './Checkbox.tsx';
import { cx } from './cx.ts';
import { DataTableCards, type DataTableStack } from './DataTableCards.tsx';
import { ValueBasis, type ValueBasisKind } from './ValueBasis.tsx';

export type { DataTableStack };

/** Built in the feature's component, where headers come from t() (ADR-003 keeps React and i18n out of `domain/`). */
export type DataTableColumn<Row> = {
  id: string;
  header: string;
  /** The full name behind a short header ("Claims"): its tooltip and expansion (`<abbr title>`). */
  headerTitle?: string;
  cell: (row: Row) => ReactNode;
  sortable?: boolean;
  /** Tabular figures, aligned to the start like every column (Credalent Blue DataTable); sorts descending first (highest score on top). */
  numeric?: boolean;
  /** The column's value basis, stated once here so its cells hold only the number (AGENTS.md 1.7, DESIGN.md). */
  basis?: { kind: ValueBasisKind; label: string };
  /** The column's width ("6rem"), for a narrow column whose header must not be squeezed. */
  width?: string;
  /** The row actions column (`RowActions`): last, as narrow as its icons, its header read but not drawn. */
  actions?: boolean;
  /** Keep each cell on one line: dates, times, numbers, short statuses. A long value scrolls with the table. */
  nowrap?: boolean;
};

export type SortDirection = 'ascending' | 'descending';
export type DataTableSort = { columnId: string; direction: SortDirection };

export type DataTableSelection<Row> = {
  selectedIds: readonly string[];
  onSelectedIdsChange: (ids: string[]) => void;
  /**
   * Names the select-all checkbox. Select-all means "all rows shown": it ticks or clears the visible rows only, and ids
   * the filter hides stay as they are. Say so in the label, e.g. "Select all 7 shown", and tell the bulk bar about
   * hidden selected rows (BulkActionBar `hiddenLabel`) or clear the selection when the filter changes.
   */
  allLabel: string;
  /** Names a row's checkbox, e.g. "Select Youssef Aziz". */
  rowLabel: (row: Row) => string;
  /** A row this returns false for has no checkbox and is left out of select-all; every row by default. */
  isSelectable?: (row: Row) => boolean;
};

export type DataTableProps<Row> = {
  /** Names the table for assistive technology. */
  caption: string;
  renderDetails?: ((row: Row) => ReactNode) | undefined;
  columns: DataTableColumn<Row>[];
  rows: Row[];
  getRowId: (row: Row) => string;
  /** Controlled by the caller, which sorts the rows (often on the server). */
  sort?: DataTableSort | undefined;
  onSortChange?: (sort: DataTableSort) => void;
  /** A row's checkbox here is a setting, not a selection: the row is not shaded while it is ticked. */
  plainRows?: boolean;
  /** Adds the "Select" checkbox column. */
  selection?: DataTableSelection<Row>;
  /**
   * Consecutive rows with the same non-null key are one <tbody>, headed by a row-group header naming them (a ranking's
   * tied band, AIV-P1-244). Rows with a null key are not grouped. The caller orders the rows.
   */
  group?: { key: (row: Row) => string | null; heading: (row: Row) => ReactNode };
  /**
   * Below 768 px (Tailwind `md`) each row becomes a card instead of a table row: `title` column as the heading (a link
   * in it covers the card), the other columns as labelled lines, `action` column as a 44 px button or link last,
   * and a sort select replaces the sortable headers. Only the cards or the table is rendered, never both.
   * Absent: the table scrolls inside its box at every width.
   */
  stackBelow?: DataTableStack;
  /** Shown when there are no rows. */
  emptyMessage: ReactNode;
  loading?: boolean;
  /** Announced while loading, e.g. "Loading applications", from i18n. */
  loadingLabel?: string | undefined;
  error?: { message: string; retryLabel: string; onRetry: () => void };
  /** Above the table, inside its frame: the list's search and filters (master data lists, AIV-P1-683). */
  toolbar?: ReactNode;
  /** Under the table: "Showing 7 of 64 …" and the caller's "Show more" button. */
  footer?: ReactNode;
  /**
   * The page's one list (DESIGN.md "List pages"): from 1024 px the window stops scrolling and only this table's rows
   * do, under the header that stays (styles.css `[data-fill]`). Only for a page that holds this one table and nothing
   * under or beside it: any other page scrolls as a whole in its area.
   */
  fill?: boolean;
  /** For layout. */
  className?: string;
};

const SKELETON_ROWS = 5;
const NARROW = '(max-width: 767.98px)';
const subscribeNarrow = (onChange: () => void) => {
  if (typeof matchMedia !== 'function') return () => {};
  const query = matchMedia(NARROW);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const isNarrow = () => typeof matchMedia === 'function' && matchMedia(NARROW).matches;
// Spec: 24 px at the first and last cell, 16 px between. Inner cells stay px-3 (12 px): the 8-column ranking must fit 1280 without scrolling sideways.
const cellEdge = 'border-b border-border px-3 align-middle first:ps-6 last:pe-6';
// A closed row is 44 px: a 36 px dense button, 4 px above it, and 3 px and the row's 1 px border below it.
const cellBase = `h-11 pt-1 pb-0.75 ${cellEdge}`;

/**
 * A real <table> in its own scroll box, so a wide table scrolls inside the box at phone width, never the page.
 * Empty, loading and error replace the body; the header stays so the columns are still announced.
 */
export function DataTable<Row>({
  caption,
  renderDetails,
  plainRows,
  columns,
  rows,
  getRowId,
  sort,
  onSortChange,
  selection,
  group,
  stackBelow,
  emptyMessage,
  loading = false,
  loadingLabel,
  error,
  toolbar,
  footer,
  fill,
  className,
}: DataTableProps<Row>) {
  // WCAG 2.1.1: a table wider or taller than its box scrolls inside it. With nothing focusable inside to scroll it by
  // keyboard, the box then takes focus and is named, as a region (axe scrollable-region-focusable); otherwise no tab stop.
  const focusWhenScrolling = useCallback(
    (box: HTMLDivElement | null) => {
      if (!box) return;
      const update = () => {
        const scrolls =
          (box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight) &&
          !box.querySelector('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
        for (const [name, value] of [
          ['tabindex', '0'],
          ['role', 'region'],
          ['aria-label', caption],
        ] as const)
          if (scrolls) box.setAttribute(name, value);
          else box.removeAttribute(name);
      };
      // Applied at once: the ref runs before paint, so the first frame is already reachable by keyboard.
      update();
      if (typeof ResizeObserver === 'undefined') return;
      const resize = new ResizeObserver(update);
      resize.observe(box);
      const table = box.querySelector('table');
      if (table) resize.observe(table);
      // A row gaining or losing a link or button changes whether the box needs a tab stop without resizing anything.
      const mutation = new MutationObserver(update);
      mutation.observe(box, { childList: true, subtree: true });
      return () => {
        resize.disconnect();
        mutation.disconnect();
      };
    },
    [caption],
  );
  // The server and the first client render draw the table; a phone then swaps to cards (no layout is guessed in CSS).
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow, () => false);
  const stacked = stackBelow !== undefined && narrow;
  const ids = rows.filter((row) => selection?.isSelectable?.(row) ?? true).map(getRowId);
  const selected = new Set(selection?.selectedIds);
  const selectedHere = ids.filter((id) => selected.has(id)).length;
  // Empty means nothing to select: no select-all box (Gherkin: "no header checkbox").
  const showSelect = selection && !loading && !error && ids.length > 0;
  const span = columns.length + (showSelect ? 1 : 0);

  const toggleAll = () =>
    selection?.onSelectedIdsChange(
      selectedHere === ids.length
        ? [...selected].filter((id) => !ids.includes(id))
        : [...new Set([...selected, ...ids])],
    );
  const toggleRow = (id: string) =>
    selection?.onSelectedIdsChange(selected.has(id) ? [...selected].filter((s) => s !== id) : [...selected, id]);

  const nextSort = (column: DataTableColumn<Row>): DataTableSort => {
    const first: SortDirection = column.numeric ? 'descending' : 'ascending';
    const flip: SortDirection = sort?.direction === 'ascending' ? 'descending' : 'ascending';
    return { columnId: column.id, direction: sort?.columnId === column.id ? flip : first };
  };

  let body: ReactNode;
  // Runs of consecutive rows with the same group key (null: not grouped), each its own <tbody>.
  const runs: { key: string | null; rows: Row[] }[] = [];
  if (error) {
    body = (
      <tr>
        <td colSpan={span} className={cx(cellEdge, 'py-6 text-center')}>
          <p role="alert" className="mb-3 text-body text-text">
            {error.message}
          </p>
          <Button onClick={error.onRetry}>{error.retryLabel}</Button>
        </td>
      </tr>
    );
  } else if (loading) {
    body = Array.from({ length: SKELETON_ROWS }, (_, i) => (
      <tr key={i}>
        {columns.map((column) => (
          <td key={column.id} className={cellBase}>
            <Skeleton className="h-4" />
          </td>
        ))}
      </tr>
    ));
  } else if (rows.length === 0) {
    body = (
      <tr>
        <td colSpan={span} className={cx(cellEdge, 'py-6 text-center text-text-2')}>
          {emptyMessage}
        </td>
      </tr>
    );
  } else {
    for (const row of rows) {
      const key = group?.key(row) ?? null;
      const last = runs.at(-1);
      if (last?.key === key) last.rows.push(row);
      else runs.push({ key, rows: [row] });
    }
  }
  const rowsOf = (run: Row[]) =>
    run.map((row) => {
      const id = getRowId(row);
      const details = renderDetails?.(row);
      return (
        <Fragment key={id}>
          <tr className={plainRows ? undefined : 'group/row has-checked:bg-surface-subtle'}>
            {showSelect && (
              <td className={cx(cellEdge, 'h-11 w-12')}>
                {/* -mb-px: the 44 px target sits over the row's 1 px border, so the row stays 44 px. */}
                {(selection.isSelectable?.(row) ?? true) && (
                  <Checkbox
                    checked={selected.has(id)}
                    onChange={() => toggleRow(id)}
                    label={<span className="sr-only">{selection.rowLabel(row)}</span>}
                    className="-mb-px w-full justify-center"
                  />
                )}
              </td>
            )}
            {columns.map((column) => (
              <td
                key={column.id}
                className={cx(
                  cellBase,
                  column.numeric ? 'tabular-nums' : undefined,
                  // The actions stay in view at the end of a table wider than its card (AIV-P1-787). A sticky cell holds
                  // its open menu in its own layer, so while open it goes above the rows drawn after it (AIV-P1-801).
                  column.actions
                    ? 'sticky end-0 bg-surface text-end has-aria-expanded:z-10 group-has-checked/row:bg-surface-subtle'
                    : 'text-start',
                  (column.nowrap || column.actions) && 'whitespace-nowrap',
                )}
              >
                {column.cell(row)}
              </td>
            ))}
          </tr>
          {details && (
            <tr>
              <td colSpan={span} className="border-b border-border bg-surface-subtle px-6 py-5">
                {details}
              </td>
            </tr>
          )}
        </Fragment>
      );
    });

  const cardState = error
    ? {
        kind: 'node' as const,
        node: (
          <>
            <p role="alert" className="mb-3 text-body text-text">
              {error.message}
            </p>
            <Button onClick={error.onRetry}>{error.retryLabel}</Button>
          </>
        ),
      }
    : loading
      ? { kind: 'skeleton' as const }
      : rows.length === 0
        ? { kind: 'node' as const, node: <span className="text-body text-text-2">{emptyMessage}</span> }
        : undefined;

  return (
    <div
      data-fill={fill || undefined}
      className={cx(
        'group/table flex flex-col overflow-hidden rounded-card border border-border bg-surface shadow-1',
        // Never shorter than its filters, header, three rows and pager: under that, the page's area scrolls.
        fill && 'lg:min-h-70',
        className,
      )}
    >
      {/* The status stays mounted so a change of its text is announced; the table carries aria-busy. */}
      {loadingLabel && <output className="sr-only">{loading ? loadingLabel : ''}</output>}
      {/* 56 px with its 44 px controls. */}
      {toolbar && <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-1.5">{toolbar}</div>}
      {stacked ? (
        <DataTableCards
          plainRows={plainRows}
          renderDetails={renderDetails}
          columns={columns}
          stack={stackBelow}
          runs={runs}
          heading={group?.heading}
          getRowId={getRowId}
          rowCount={rows.length}
          sort={sort}
          onSortChange={onSortChange}
          select={
            showSelect
              ? {
                  all: {
                    checked: selectedHere === ids.length,
                    indeterminate: selectedHere > 0 && selectedHere < ids.length,
                    label: selection.allLabel,
                    onChange: toggleAll,
                  },
                  isSelected: (id) => selected.has(id),
                  toggle: toggleRow,
                  rowLabel: selection.rowLabel,
                  isSelectable: selection.isSelectable,
                }
              : undefined
          }
          state={cardState}
        />
      ) : (
        // Positioned, so a visually hidden (absolute) label inside stays in the clip and never widens the page.
        // The tab stop is in the server HTML too, so axe and keyboard users reach the box before hydration; a region
        // role and name are not (a landmark named as its section would repeat it, axe landmark-unique), and the ref
        // callback adds them while the box scrolls and removes the tab stop when it fits or holds controls of its own.
        // React never re-adds an unchanged prop, and a changed caption re-runs the callback.
        <div
          ref={focusWhenScrolling}
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable box needs a tab stop (WCAG 2.1.1)
          tabIndex={0}
          data-table-scroll
          // scroll-pt-13: a focused control scrolls clear of the sticky header (45 px with a sort button) and its ring.
          className="relative min-h-0 scroll-pt-13 overflow-auto print:overflow-visible"
        >
          {/* data-dense: the one place a compact button is 36px (with a fine pointer). */}
          {/* A paged list (its footer holds the Pager's steps) keeps the height of a 44 px header and 10 rows of 44 px,
              so a short last page does not move the pager; the page's own list keeps it while it loads too. The space
              is empty, not rows, so in a short window a short last page scrolls over it: the pager matters more.
              shortcut: rows of two lines (the audit log's date and time) are taller, so their pager still moves on a
              short last page; give the table a row-height prop if that is noticed. */}
          <div className={cx('group-has-data-pager/table:min-h-121', fill && loading && 'min-h-121')}>
            <table
              data-dense
              aria-busy={loading || undefined}
              className={cx(
                'w-full border-separate border-spacing-0 text-meta text-text',
                // The footer draws the line under the last row, also where the box cuts a row.
                footer ? '[&>tbody:last-child>tr:last-child>*]:border-b-0' : undefined,
              )}
            >
              <caption className="sr-only">{caption}</caption>
              {/* The header sticks to the top of the scroll box: in view while the rows scroll under it (`fill`). */}
              <thead className="sticky top-0 z-10 bg-surface-subtle text-label font-bold text-text-2">
                <tr>
                  {showSelect && (
                    <th scope="col" className={cx(cellEdge, 'w-12')}>
                      <Checkbox
                        checked={selectedHere === ids.length}
                        ref={(input) => {
                          if (input) input.indeterminate = selectedHere > 0 && selectedHere < ids.length;
                        }}
                        onChange={toggleAll}
                        label={<span className="sr-only">{selection.allLabel}</span>}
                        className="-mb-px w-full justify-center"
                      />
                    </th>
                  )}
                  {columns.map((column) => {
                    const sortable = column.sortable && onSortChange;
                    const active = sortable && sort?.columnId === column.id;
                    return (
                      <th
                        key={column.id}
                        scope="col"
                        style={column.width ? { width: column.width } : undefined}
                        // APG sortable table: aria-sort only on the sorted header.
                        // shortcut: a sort change is not announced live (some screen readers ignore an aria-sort change),
                        // upgrade with a polite status message if user testing shows people miss it.
                        aria-sort={active ? sort?.direction : undefined}
                        className={cx(
                          cellEdge,
                          'text-start',
                          column.actions && 'sticky end-0 w-px bg-surface-subtle',
                          (column.width || column.nowrap) && 'whitespace-nowrap',
                          // 40 px of header with its border; 44 px with a sort button or the select-all box, which keep their target.
                          !sortable && 'pt-2.5 pb-2.25',
                        )}
                      >
                        {sortable ? (
                          <button
                            type="button"
                            onClick={() => onSortChange(nextSort(column))}
                            className={cx(
                              '-mb-px inline-flex min-h-11 cursor-pointer items-center gap-1 font-bold',
                              'hover:text-text',
                              active && 'text-text',
                            )}
                          >
                            {column.header}
                            {column.basis && <ValueBasis basis={column.basis.kind} label={column.basis.label} />}
                            <SortIcon direction={active ? sort?.direction : undefined} />
                          </button>
                        ) : (
                          <span className={column.actions ? 'sr-only' : 'inline-flex items-center gap-1.5'}>
                            {column.headerTitle ? (
                              <abbr title={column.headerTitle} className="no-underline">
                                {column.header}
                              </abbr>
                            ) : (
                              column.header
                            )}
                            {column.basis && <ValueBasis basis={column.basis.kind} label={column.basis.label} />}
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              {runs.length === 0 ? (
                <tbody>{body}</tbody>
              ) : (
                runs.map(({ key, rows: run }, i) => (
                  <tbody key={`${key ?? 'rows'}-${i}`}>
                    {key !== null && group && run[0] !== undefined && (
                      <tr>
                        <th
                          scope="rowgroup"
                          colSpan={span}
                          className={cx(cellBase, 'bg-surface-subtle text-start text-meta font-bold text-text')}
                        >
                          {group.heading(run[0])}
                        </th>
                      </tr>
                    )}
                    {rowsOf(run)}
                  </tbody>
                ))
              )}
            </table>
          </div>
        </div>
      )}
      {footer && (
        <div
          className={cx(
            // shrink-0: in a `fill` table a footer of two lines would shrink to its min height and cut the pager.
            'flex min-h-13 shrink-0 flex-wrap items-center justify-between gap-2 px-6 py-1 text-meta text-text-2',
            // The cards keep the line under their last one.
            !stacked && 'border-t border-border',
          )}
        >
          {/* Rich text arrives as an array of nodes; one span keeps it one sentence, not flex items. */}
          {Array.isArray(footer) ? <span>{footer}</span> : footer}
        </div>
      )}
    </div>
  );
}

const sortPaths = { ascending: 'm4 10 4-4 4 4', descending: 'm4 6 4 4 4-4', none: 'm5 6 3-3 3 3M5 10l3 3 3-3' };

function SortIcon({ direction }: { direction: SortDirection | undefined }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
    >
      <path d={sortPaths[direction ?? 'none']} />
    </svg>
  );
}
