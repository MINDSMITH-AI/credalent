import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BulkActionBar, type BulkAction } from './BulkActionBar.tsx';
import { DataTable, type DataTableColumn, type DataTableSort } from './DataTable.tsx';
import { FilterTabs } from './FilterTabs.tsx';
import { Pager } from './Pager.tsx';
import { chooseOption } from './testing.ts';
import { NotAvailable } from './ValueBasis.tsx';

// Synthetic cast: docs/00-product/personas.md (Inbox arrivals).
type Application = { id: string; name: string; backed: number; needsAction: boolean; rubricApproved: boolean };

const inbox: Application[] = [
  { id: 'a1', name: 'Fatima Al Hammadi', backed: 52, needsAction: true, rubricApproved: true },
  { id: 'a2', name: 'Sneha Iyer', backed: 61, needsAction: false, rubricApproved: true },
  { id: 'a3', name: 'Anna Schmidt', backed: 47, needsAction: true, rubricApproved: true },
  { id: 'a4', name: 'Mark Reyes', backed: 58, needsAction: false, rubricApproved: false },
  { id: 'a5', name: 'Youssef Aziz', backed: 66, needsAction: false, rubricApproved: true },
  { id: 'a6', name: 'Paolo Garcia', backed: 39, needsAction: false, rubricApproved: true },
  { id: 'a7', name: 'Tarek Mansour', backed: 63, needsAction: false, rubricApproved: true },
];

const columns: DataTableColumn<Application>[] = [
  { id: 'name', header: 'Candidate', cell: (r) => r.name, sortable: true },
  { id: 'backed', header: 'Backed score', cell: (r) => r.backed, sortable: true, numeric: true },
];

const nameColumn = (link: boolean): DataTableColumn<Application>[] => [
  { id: 'name', header: 'Candidate', cell: (r) => (link ? <a href={`#${r.id}`}>{r.name}</a> : r.name) },
];

type Preview = { title: string; ids: readonly string[] };

const filters = {
  all: () => true,
  needsAction: (r: Application) => r.needsAction,
  rubric: (r: Application) => !r.rubricApproved,
};

/** What a feature does: keeps filter, sort and selection, filters and sorts the rows, and opens the preview. */
function InboxHarness({ rows, onPreview }: { rows: Application[]; onPreview: (p: Preview) => void }) {
  const [filter, setFilter] = useState<keyof typeof filters>('all');
  const [sort, setSort] = useState<DataTableSort>();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const shown = rows.filter(filters[filter]).toSorted((a, b) => {
    if (!sort) return 0;
    const key = sort.columnId as 'name' | 'backed';
    const order = a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0;
    return sort.direction === 'ascending' ? order : -order;
  });
  const hidden = selectedIds.filter((id) => !shown.some((r) => r.id === id)).length;
  const actions: BulkAction<Preview>[] = ['Request evidence', 'Assess fully', 'Save for later'].map((label) => ({
    id: label,
    label,
    preview: (ids) => ({ title: `Preview: ${label}`, ids }),
  }));
  return (
    <>
      <FilterTabs
        label="Filter applications"
        value={filter}
        onValueChange={(v) => setFilter(v as keyof typeof filters)}
        tabs={[
          { value: 'all', label: 'All', count: rows.length },
          { value: 'needsAction', label: 'Needs your action', count: rows.filter(filters.needsAction).length },
          { value: 'rubric', label: 'Rubric not approved', count: rows.filter(filters.rubric).length },
        ]}
      />
      <DataTable
        caption="Applications"
        columns={columns}
        rows={shown}
        getRowId={(r) => r.id}
        sort={sort}
        onSortChange={setSort}
        selection={{
          selectedIds,
          onSelectedIdsChange: setSelectedIds,
          allLabel: 'Select all shown',
          rowLabel: (r) => `Select ${r.name}`,
        }}
        emptyMessage="No applications yet."
      />
      <BulkActionBar
        label="Bulk actions"
        selectedIds={selectedIds}
        selectedLabel={`${selectedIds.length} selected`}
        hiddenLabel={hidden ? `${hidden} hidden by the filter` : undefined}
        actions={actions}
        onPreview={onPreview}
      />
    </>
  );
}

const bodyNames = () =>
  within(screen.getAllByRole('rowgroup')[1] as HTMLElement)
    .getAllByRole('row')
    .map((row) => within(row).getAllByRole('cell')[1]?.textContent);

describe('Scenario: Selecting rows reveals the bulk-action bar', () => {
  // SAFETY: mutation check: rendered the bar's actions when nothing is selected -> 'shows "2 selected" and the three actions' failed
  it('shows "2 selected" and the three actions', async () => {
    render(<InboxHarness rows={inbox} onPreview={vi.fn()} />);
    expect(screen.getAllByRole('row')).toHaveLength(8); // header + 7
    expect(screen.queryByRole('button', { name: 'Request evidence' })).toBeNull();
    expect(screen.queryByRole('region')).toBeNull(); // the closed bar is not an empty landmark

    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Youssef Aziz' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Paolo Garcia' }));

    expect(screen.getByRole('status').textContent).toBe('2 selected');
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toBeTruthy();
    for (const name of ['Request evidence', 'Assess fully', 'Save for later']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  it('an action with a short label shows it after its icon and keeps the full label as its name (AIV-P1-724)', () => {
    const pack = {
      id: 'pack',
      label: 'Add to decision pack',
      shortLabel: 'Pack',
      icon: <svg aria-hidden="true" />,
      preview: () => ({}),
    };
    render(
      <BulkActionBar
        label="Bulk"
        selectedIds={['a1']}
        selectedLabel="1 selected"
        actions={[pack]}
        onPreview={vi.fn()}
      />,
    );
    const button = screen.getByRole('button', { name: 'Add to decision pack' });
    expect(button.textContent).toBe('Pack');
    expect(button.querySelector('svg')).toBeTruthy();
  });

  // SAFETY: mutation check: dropped the indeterminate assignment -> 'select-all is mixed while some rows are ticked, then ticks and clears every row' failed
  it('select-all is mixed while some rows are ticked, then ticks and clears every row', async () => {
    render(<InboxHarness rows={inbox} onPreview={vi.fn()} />);
    const all = screen.getByRole('checkbox', { name: 'Select all shown' }) as HTMLInputElement;
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Youssef Aziz' }));
    expect(all.indeterminate).toBe(true);
    expect(all.checked).toBe(false);

    await userEvent.click(all);
    expect(all.indeterminate).toBe(false);
    expect(screen.getByRole('status').textContent).toBe('7 selected');

    await userEvent.click(all);
    expect(screen.getAllByRole('checkbox').every((c) => !(c as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  // SAFETY: mutation check: dropped hiddenLabel from the bar's status -> 'select-all ticks only the rows shown…' failed
  it('select-all ticks only the rows shown, and the bar says how many selected rows the filter hides', async () => {
    render(<InboxHarness rows={inbox} onPreview={vi.fn()} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Youssef Aziz' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Needs your action 2' }));
    expect(screen.getByRole('status').textContent).toBe('1 selected · 1 hidden by the filter');

    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all shown' }));
    expect(screen.getByRole('status').textContent).toBe('3 selected · 1 hidden by the filter');

    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all shown' })); // clears the shown rows only
    expect(screen.getByRole('status').textContent).toBe('1 selected · 1 hidden by the filter');

    await userEvent.click(screen.getByRole('radio', { name: 'All 7' }));
    expect(screen.getByRole('status').textContent).toBe('1 selected');
  });

  // SAFETY: mutation check: dropped `sticky` from the open bar's classes -> 'sticks to the foot…' failed
  it('sticks to the foot of the window while open, so ticking a row never moves the table, and holds the extra controls', async () => {
    render(<InboxHarness rows={inbox} onPreview={vi.fn()} />);
    expect(document.querySelector('[data-bulk-bar]')).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Youssef Aziz' }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    // Docked (AIV-P1-E23): flush with the foot and as wide as the table, so no row shows beside or under it.
    expect(bar.className.split(' ')).toEqual(expect.arrayContaining(['sticky', 'bottom-0', 'z-30']));
    expect(bar.className.split(' ')).not.toContain('w-fit');
    expect(bar.hasAttribute('data-bulk-bar')).toBe(true);
    render(
      <BulkActionBar label="Other" selectedIds={['a1']} selectedLabel="1" actions={[]} onPreview={vi.fn()}>
        <button type="button">Clear selection</button>
      </BulkActionBar>,
    );
    expect(
      within(screen.getByRole('region', { name: 'Other' })).getByRole('button', { name: 'Clear selection' }),
    ).toBeTruthy();
  });

  it('each checkbox is inside a 44px label target', () => {
    render(<InboxHarness rows={inbox} onPreview={vi.fn()} />);
    const label = screen.getByRole('checkbox', { name: 'Select Youssef Aziz' }).closest('label');
    expect(label?.className.split(' ')).toEqual(expect.arrayContaining(['min-h-11']));
  });
});

const bar = (action: BulkAction<object>) => (
  <BulkActionBar label="Bulk actions" selectedIds={['a5']} selectedLabel="1" actions={[action]} onPreview={vi.fn()} />
);

describe('Scenario: A bulk action opens a preview, never a direct change', () => {
  // SAFETY: mutation check: called the action handler with [] instead of selectedIds -> 'hands the preview built from the selected ids to the caller and changes nothing' failed
  it('hands the preview built from the selected ids to the caller and changes nothing', async () => {
    const onPreview = vi.fn();
    render(<InboxHarness rows={inbox} onPreview={onPreview} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Youssef Aziz' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Paolo Garcia' }));
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence' }));

    expect(onPreview).toHaveBeenCalledExactlyOnceWith({ title: 'Preview: Request evidence', ids: ['a5', 'a6'] });
    // The selection stays, so cancelling the preview loses nothing.
    expect(screen.getByRole('status').textContent).toBe('2 selected');
  });

  // Proven by `pnpm typecheck`, which checks each @ts-expect-error.
  // SAFETY: mutation check: dropped `& { then?: never }` from BulkPreviewHandler -> 'the handler type returns a preview; a mutation does not type-check' failed in tsc (unused @ts-expect-error)
  it('the handler type returns a preview; a mutation does not type-check', () => {
    const createRequest = vi.fn(async (_ids: readonly string[]) => {});
    // @ts-expect-error a handler that returns a promise is a direct change, not a preview
    bar({ id: 'x', label: 'Request evidence', preview: (ids) => createRequest(ids) });
    // @ts-expect-error a handler that returns nothing is a direct change, not a preview
    bar({ id: 'x', label: 'Request evidence', preview: (ids) => void createRequest(ids) });
    bar({ id: 'x', label: 'Request evidence', preview: (ids) => ({ ids }) });
    expect(createRequest).not.toHaveBeenCalled();
  });
});

// AIV-P1-787, F101: a table wider than its card scrolls, and its row actions stay at the visible end.
describe('row actions', () => {
  it("stay stuck to the end of the row, on the row's own ground", () => {
    render(
      <DataTable
        caption="Applications"
        columns={[...nameColumn(false), { id: 'actions', header: 'Actions', actions: true, cell: () => 'Open' }]}
        rows={inbox.slice(0, 1)}
        getRowId={(r) => r.id}
        emptyMessage="None"
      />,
    );
    expect(screen.getByRole('cell', { name: 'Open' }).className.split(' ')).toEqual(
      expect.arrayContaining(['sticky', 'end-0', 'bg-surface']),
    );
    expect(screen.getByRole('columnheader', { name: 'Actions' }).className.split(' ')).toEqual(
      expect.arrayContaining(['sticky', 'end-0', 'bg-surface-subtle']),
    );
  });
});

describe('Scenario: Sorting is announced', () => {
  // SAFETY: mutation check: numeric columns sort ascending first, and aria-sort removed -> 'activating "Backed score" sorts descending…' failed
  it('activating "Backed score" sorts descending and sets aria-sort, a second press flips it', async () => {
    render(<InboxHarness rows={inbox} onPreview={vi.fn()} />);
    const header = screen.getByRole('columnheader', { name: 'Backed score' });
    expect(header.hasAttribute('aria-sort')).toBe(false);

    await userEvent.click(within(header).getByRole('button', { name: 'Backed score' }));
    expect(header.getAttribute('aria-sort')).toBe('descending');
    expect(bodyNames()[0]).toBe('Youssef Aziz');
    expect(bodyNames().at(-1)).toBe('Paolo Garcia');

    await userEvent.keyboard('{Enter}');
    expect(header.getAttribute('aria-sort')).toBe('ascending');
    expect(bodyNames()[0]).toBe('Paolo Garcia');
  });

  it('a text column sorts ascending first and only the active column carries a direction', async () => {
    render(<InboxHarness rows={inbox} onPreview={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Candidate' }));
    expect(screen.getByRole('columnheader', { name: 'Candidate' }).getAttribute('aria-sort')).toBe('ascending');
    expect(screen.getByRole('columnheader', { name: 'Backed score' }).hasAttribute('aria-sort')).toBe(false);
    expect(bodyNames()[0]).toBe('Anna Schmidt');
  });
});

describe('Scenario: Filter tabs show counts and work by keyboard', () => {
  const five = inbox.slice(0, 5);

  // Native radios: the browser gives one Tab stop and the arrow keys (in the reading direction); this proves the wiring.
  // SAFETY: mutation check: dropped onValueChange from FilterTabs -> 'right arrow selects…' failed
  it('right arrow selects "Needs your action" and the table shows 2 rows', async () => {
    render(<InboxHarness rows={five} onPreview={vi.fn()} />);
    const group = screen.getByRole('radiogroup', { name: 'Filter applications' });
    const names = within(group)
      .getAllByRole('radio')
      .map((r) => r.closest('label')?.textContent);
    expect(names).toEqual(['All 5', 'Needs your action 2', 'Rubric not approved 1']);

    await userEvent.tab();
    expect(document.activeElement).toBe(within(group).getByRole('radio', { name: 'All 5' }));
    await userEvent.keyboard('{ArrowRight}');

    const needs = within(group).getByRole('radio', { name: 'Needs your action 2' });
    expect(needs).toHaveProperty('checked', true);
    expect(document.activeElement).toBe(needs);
    expect(screen.getAllByRole('row')).toHaveLength(3); // header + 2

    await userEvent.tab(); // one Tab stop: the next Tab leaves the tabs
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'Select all shown' }));
  });

  it('draws the checked tab with the brand underline and keeps the 44px target', () => {
    render(<InboxHarness rows={five} onPreview={vi.fn()} />);
    const tab = screen.getByRole('radio', { name: 'All 5' });
    expect(tab.className).toContain('sr-only');
    expect(tab.closest('label')?.className.split(' ')).toEqual(
      expect.arrayContaining(['has-checked:border-brand', 'min-h-11']),
    );
  });
});

describe('Scenario: Empty, loading and error states', () => {
  const base = {
    caption: 'Applications',
    columns,
    getRowId: (r: Application) => r.id,
    emptyMessage: 'No applications yet.',
    selection: {
      selectedIds: [],
      onSelectedIdsChange: vi.fn(),
      allLabel: 'Select all shown',
      rowLabel: () => 'Select',
    },
  };

  it('no rows: the caller’s empty message and no header checkbox', () => {
    render(<DataTable {...base} rows={[]} />);
    expect(screen.getByText('No applications yet.')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  // SAFETY: mutation check: SKELETON_ROWS 5 -> 3, dropped aria-busy, and emptied the loading status -> 'loading: 5 skeleton rows…' failed
  it('loading: 5 skeleton rows with aria-busy="true", and the loading label is announced', () => {
    const { rerender } = render(<DataTable {...base} rows={[]} loading loadingLabel="Loading applications" />);
    expect(screen.getByRole('status').textContent).toBe('Loading applications');
    const table = screen.getByRole('table', { name: 'Applications' });
    expect(table.getAttribute('aria-busy')).toBe('true');
    expect(within(screen.getAllByRole('rowgroup')[1] as HTMLElement).getAllByRole('row')).toHaveLength(5);
    expect(screen.queryByText('No applications yet.')).toBeNull();

    rerender(<DataTable {...base} rows={inbox} loadingLabel="Loading applications" />);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  // SAFETY: mutation check: dropped role="alert" from the error message -> 'error: "Could not load this list."…' failed
  it('error: "Could not load this list." with a "Try again" button', async () => {
    const onRetry = vi.fn();
    render(
      <DataTable
        {...base}
        rows={inbox}
        error={{ message: 'Could not load this list.', retryLabel: 'Try again', onRetry }}
      />,
    );
    expect(screen.getByRole('alert').textContent).toBe('Could not load this list.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.queryByText('Youssef Aziz')).toBeNull();
    expect(screen.getByRole('table').hasAttribute('aria-busy')).toBe(false);
  });
});

describe('DataTable structure', () => {
  it('is a real table named by its caption, with column headers, in its own scroll box, with a footer slot', () => {
    render(
      <DataTable
        caption="Applications"
        columns={columns}
        rows={inbox}
        getRowId={(r) => r.id}
        emptyMessage=""
        footer={<button type="button">Show more</button>}
      />,
    );
    const table = screen.getByRole('table', { name: 'Applications' });
    expect(table.tagName).toBe('TABLE');
    expect(screen.getAllByRole('columnheader').map((h) => h.getAttribute('scope'))).toEqual(['col', 'col']);
    expect(table.closest('.overflow-auto')).toBeTruthy();
    expect(table.querySelector('thead')?.className).toContain('sticky');
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy();
    // Without onSortChange or selection there are no sort buttons and no checkbox column.
    expect(screen.queryAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('checkbox')).toBeNull();
    // Credalent Blue: numbers align to the start, in tabular figures, in 13 px text.
    const numberCell = within(screen.getAllByRole('row')[1] as HTMLElement).getAllByRole('cell')[1];
    expect(numberCell?.className).toContain('tabular-nums');
    expect(numberCell?.className).toContain('text-start');
    expect(numberCell?.className).not.toContain('text-end');
    expect(table.className).toContain('text-meta');
    // 24 px at the first and last cell of a row.
    const cells = within(screen.getAllByRole('row')[1] as HTMLElement).getAllByRole('cell');
    expect(cells[0]?.className).toContain('first:ps-6');
    expect(cells.at(-1)?.className).toContain('last:pe-6');
  });
});

const decade = (r: Application) => (r.backed < 50 ? `${Math.floor(r.backed / 10) * 10}` : null);

describe('Grouped rows (AIV-P1-244)', () => {
  it('puts each run of rows with one key in its own <tbody>, headed by a row-group header; ungrouped rows have none', () => {
    render(
      <DataTable
        caption="Applications"
        columns={columns}
        rows={inbox.toSorted((a, b) => b.backed - a.backed)}
        getRowId={(r) => r.id}
        group={{ key: decade, heading: (r) => `Up to ${decade(r)}s` }}
        emptyMessage=""
      />,
    );
    const bodies = screen.getAllByRole('rowgroup').slice(1);
    expect(bodies.map((body) => within(body).queryByRole('rowheader')?.textContent ?? null)).toEqual([
      null,
      'Up to 40s',
      'Up to 30s',
    ]);
    const header = within(bodies[1] as HTMLElement).getByRole('rowheader');
    expect([header.getAttribute('scope'), header.getAttribute('colspan')]).toEqual(['rowgroup', '2']);
    expect(
      within(bodies[1] as HTMLElement)
        .getAllByRole('row')
        .map((row) => row.textContent),
    ).toEqual(['Up to 40s', 'Anna Schmidt47']);
  });
});

describe('Scenario: A table wider than its box can be scrolled by keyboard', () => {
  let width = 1200;
  const resized: (() => void)[] = [];
  beforeEach(() => {
    width = 1200;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized.push(callback);
        }
        observe() {
          resized.at(-1)?.();
        }
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 800);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // mutation check: `if (scrolls)` -> `if (false)` -> this test failed (no region named "Applications")
  it('the scroll box takes focus and is a named region only while the table overflows it', () => {
    render(
      <DataTable caption="Applications" columns={columns} rows={inbox} getRowId={(r) => r.id} emptyMessage="None" />,
    );
    expect(screen.getByRole('region', { name: 'Applications' }).tabIndex).toBe(0);
    width = 600;
    act(() => resized.forEach((update) => update()));
    expect(screen.queryByRole('region')).toBeNull();
  });

  // mutation check: removed the direct `update()` in the ref callback -> this test failed (no region before any observer fires)
  it('is focusable at once, before any resize callback has run', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    render(
      <DataTable caption="Applications" columns={columns} rows={inbox} getRowId={(r) => r.id} emptyMessage="None" />,
    );
    expect(screen.getByRole('region', { name: 'Applications' }).tabIndex).toBe(0);
  });

  it('becomes focusable when a table that fitted grows wider than its box', () => {
    width = 600;
    render(
      <DataTable caption="Applications" columns={columns} rows={inbox} getRowId={(r) => r.id} emptyMessage="None" />,
    );
    expect(screen.queryByRole('region')).toBeNull();
    width = 1200;
    act(() => resized.forEach((update) => update()));
    expect(screen.getByRole('region', { name: 'Applications' }).tabIndex).toBe(0);
  });

  // mutation check: removed the MutationObserver -> this test failed (the region stayed beside the new link)
  it('drops the tab stop when rows gain a link, though nothing resized', async () => {
    const props = { caption: 'Applications', rows: inbox, getRowId: (r: Application) => r.id, emptyMessage: 'None' };
    const { rerender } = render(<DataTable {...props} columns={nameColumn(false)} />);
    expect(screen.getByRole('region', { name: 'Applications' })).toBeTruthy();
    rerender(<DataTable {...props} columns={nameColumn(true)} />);
    await act(async () => {});
    expect(screen.queryByRole('region')).toBeNull();
  });

  // mutation check: removed tabIndex from the box's JSX -> this test failed (bare scroll box in the server HTML)
  it('has its tab stop, and no landmark, in the server HTML, before any script runs', () => {
    const html = renderToString(
      <DataTable caption="Applications" columns={columns} rows={inbox} getRowId={(r) => r.id} emptyMessage="None" />,
    );
    expect(html).not.toContain('role="region"');
    expect(html).toMatch(
      /<div[^>]*tabindex="0"[^>]*class="relative min-h-0 [^"]*overflow-auto[^"]*"|<div[^>]*class="relative min-h-0 [^"]*overflow-auto[^"]*"[^>]*tabindex="0"/,
    );
  });

  // mutation check: dropped the callback's dependency on the caption -> this test failed (the removed region came back)
  it('keeps the region off when a caption changes on a table that fits, and renames it on one that overflows', () => {
    width = 600;
    const props = { columns, rows: inbox, getRowId: (r: Application) => r.id, emptyMessage: 'None' };
    const { container, rerender } = render(<DataTable {...props} caption="Applications" />);
    const box = container.querySelector('.overflow-auto');
    expect(box?.hasAttribute('aria-label')).toBe(false);
    rerender(<DataTable {...props} caption="Candidates" />);
    expect(box?.hasAttribute('aria-label')).toBe(false);
    expect(box?.hasAttribute('tabindex')).toBe(false);
    width = 1200;
    act(() => resized.forEach((update) => update()));
    rerender(<DataTable {...props} caption="People" />);
    expect(screen.getByRole('region', { name: 'People' }).tabIndex).toBe(0);
  });

  // mutation check: dropped the focusable-descendant check -> this test failed (a region beside the sort buttons)
  it('adds no tab stop when the table has controls of its own to scroll it by', () => {
    render(
      <DataTable
        caption="Applications"
        columns={columns}
        rows={inbox}
        getRowId={(r) => r.id}
        sort={{ columnId: 'name', direction: 'ascending' }}
        onSortChange={() => {}}
        emptyMessage="None"
      />,
    );
    expect(screen.queryByRole('region')).toBeNull();
  });
});

describe('DataTable toolbar', () => {
  it('puts the toolbar inside the frame, before the table (AIV-P1-683)', () => {
    render(
      <DataTable
        caption="Skills"
        columns={columns}
        rows={inbox}
        getRowId={(r) => r.id}
        emptyMessage=""
        toolbar={<input type="search" aria-label="Search" />}
      />,
    );
    const search = screen.getByRole('searchbox', { name: 'Search' });
    const table = screen.getByRole('table', { name: 'Skills' });
    expect(search.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('DataTable footer', () => {
  const footerProps = {
    caption: 'x',
    columns,
    rows: inbox,
    getRowId: (r: (typeof inbox)[number]) => r.id,
    emptyMessage: '',
  };

  it('never shrinks, so a fill table with a two-line footer does not cut its pager (AIV-P1-765)', () => {
    render(<DataTable {...footerProps} fill footer={<p>Pager</p>} />);
    expect(screen.getByText('Pager').parentElement?.className).toContain('shrink-0');
  });

  it('keeps a rich-text footer (array of nodes) in one wrapper element', () => {
    render(
      <DataTable
        {...footerProps}
        footer={[
          'Open the job from ',
          <a key="a" href="https://docs.credalent.example/jobs">
            Jobs
          </a>,
          '.',
        ]}
      />,
    );
    const link = screen.getByRole('link', { name: 'Jobs' });
    // SAFETY: mutation check: removed the span wrapper -> this test failed
    expect(link.parentElement?.tagName).toBe('SPAN');
    expect(link.parentElement?.textContent).toBe('Open the job from Jobs.');
  });

  it('leaves a footer with left and right slots as direct flex children', () => {
    render(
      <DataTable
        {...footerProps}
        footer={
          <>
            <span>3 shown</span>
            <button type="button">Show all</button>
          </>
        }
      />,
    );
    const container = screen.getByRole('button', { name: 'Show all' }).parentElement;
    expect(container?.className).toContain('justify-between');
    expect(container?.children).toHaveLength(2);
  });
});

// AIV-P1-383: the value basis is stated once, in the column header; an empty cell is an em dash.
// SAFETY: mutation check: stopped rendering column.basis in the header -> this test failed
describe('a column that states its value basis', () => {
  it('shows the marker with an icon and word in the header only, and an empty cell as an em dash with its words', () => {
    render(
      <DataTable
        caption="Jobs"
        columns={[
          { id: 'job', header: 'Job', cell: (r: { job: string; n: number | null }) => r.job },
          {
            id: 'n',
            header: 'Assessed',
            basis: { kind: 'observed', label: 'Observed' },
            cell: (r) => (r.n === null ? <NotAvailable label="Not yet available" /> : r.n),
          },
        ]}
        rows={[
          { job: 'QA Automation Engineer', n: 11 },
          { job: 'Staff Backend Engineer', n: null },
        ]}
        getRowId={(r) => r.job}
        emptyMessage="None"
      />,
    );
    expect(screen.getByRole('columnheader', { name: 'AssessedObserved' })).toBeTruthy();
    const [, first, second] = screen.getAllByRole('row');
    expect(within(first as HTMLElement).queryByText('Observed')).toBeNull();
    expect((second as HTMLElement).textContent).toBe('Staff Backend Engineer—Not yet available');
  });
});

const phone = (narrow: boolean) =>
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: narrow,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

// AIV-P1-357: below 768 px a row is a card; one of table and cards is in the DOM, never both.
describe('stackBelow on a phone', () => {
  type Job = { id: string; title: string; stage: string };
  const jobs: Job[] = [
    { id: 'j1', title: 'Backend Engineer', stage: 'Round 1' },
    { id: 'j2', title: 'Designer', stage: 'Decision' },
  ];
  const stackColumns: DataTableColumn<Job>[] = [
    { id: 'title', header: 'Job', cell: (r) => <a href={`/jobs/${r.id}`}>{r.title}</a>, sortable: true },
    { id: 'stage', header: 'Stage', cell: (r) => r.stage, basis: { kind: 'observed', label: 'Observed' } },
    { id: 'open', header: 'Next action', cell: (r) => <a href={`/jobs/${r.id}/rubric`}>Open {r.title}</a> },
  ];
  const stackBelow = {
    title: 'title',
    action: 'open',
    sortLabel: 'Sort by',
    ascendingLabel: 'A to Z',
    descendingLabel: 'Z to A',
  };
  const props = {
    caption: 'Jobs',
    columns: stackColumns,
    rows: jobs,
    getRowId: (r: Job) => r.id,
    emptyMessage: 'None',
  };

  afterEach(() => vi.unstubAllGlobals());

  it('renders each label and the action once per card, and no table', () => {
    phone(true);
    render(
      <DataTable
        {...props}
        stackBelow={stackBelow}
        renderDetails={(row) => (row.id === 'j2' ? <p>Role details</p> : null)}
      />,
    );
    // SAFETY: mutation check: rendered the table beside the cards -> this test failed
    expect(screen.queryByRole('table')).toBeNull();
    const cards = screen.getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    const first = cards[0] as HTMLElement;
    expect(screen.getByText('Role details').closest('[data-card]')).toBe(cards[1]);
    expect(within(first).getAllByText('Stage')).toHaveLength(1);
    expect(within(first).getByText('Observed')).toBeTruthy();
    expect(within(first).getAllByText('Backend Engineer')).toHaveLength(1);
    expect(within(first).getAllByRole('link', { name: 'Open Backend Engineer' })).toHaveLength(1);
    // The action column is the card's last element, not a labelled line.
    expect(within(first).queryByText('Next action')).toBeNull();
  });

  it('keeps the table at desktop width and when the prop is absent', () => {
    phone(false);
    const { rerender } = render(<DataTable {...props} stackBelow={stackBelow} />);
    expect(screen.getByRole('table')).toBeTruthy();
    phone(true);
    rerender(<DataTable {...props} />);
    expect(screen.getByRole('table')).toBeTruthy();
  });

  it('sorts from a select and selects a card without opening it', async () => {
    phone(true);
    const onSortChange = vi.fn();
    const onSelectedIdsChange = vi.fn();
    render(
      <DataTable
        {...props}
        stackBelow={stackBelow}
        sort={{ columnId: 'title', direction: 'ascending' }}
        onSortChange={onSortChange}
        selection={{
          selectedIds: [],
          onSelectedIdsChange,
          allLabel: 'Select all 2 shown',
          rowLabel: (r) => `Select ${r.title}`,
        }}
      />,
    );
    const user = userEvent.setup();
    await chooseOption(user, screen.getByRole('combobox', { name: 'Sort by' }), 'Job (Z to A)');
    expect(onSortChange).toHaveBeenCalledWith({ columnId: 'title', direction: 'descending' });
    await user.click(screen.getByRole('checkbox', { name: 'Select Designer' }));
    expect(onSelectedIdsChange).toHaveBeenCalledWith(['j2']);
    await user.click(screen.getByRole('checkbox', { name: 'Select all 2 shown' }));
    expect(onSelectedIdsChange).toHaveBeenLastCalledWith(['j1', 'j2']);
  });

  it('shows the empty message and keeps group headings as list items', () => {
    phone(true);
    const { rerender } = render(<DataTable {...props} rows={[]} stackBelow={stackBelow} />);
    expect(screen.getByText('None')).toBeTruthy();
    rerender(
      <DataTable
        {...props}
        stackBelow={stackBelow}
        group={{ key: (r) => (r.id === 'j1' ? 'a' : null), heading: () => 'Tied #1' }}
      />,
    );
    expect(screen.getByText('Tied #1')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });
});

describe('the card breakpoint', () => {
  it('asks for cards below 768 px', () => {
    const queries: string[] = [];
    vi.stubGlobal('matchMedia', (media: string) => {
      queries.push(media);
      return { media, matches: false, addEventListener: () => {}, removeEventListener: () => {} };
    });
    render(
      <DataTable
        caption="Jobs"
        columns={[{ id: 't', header: 'Title', cell: () => 'x' }]}
        rows={[{ id: 'a' }]}
        getRowId={(r) => r.id}
        emptyMessage=""
        stackBelow={{ title: 't', sortLabel: 'Sort', ascendingLabel: 'Up', descendingLabel: 'Down' }}
      />,
    );
    expect(queries).toContain('(max-width: 767.98px)');
  });
});

// AIV-P1-530: a narrow column such as "Up to" is given its width, and its header stays on one line.
// SAFETY: mutation check: dropped the header's style -> this test failed
it('a column width is set on its header, which never wraps', () => {
  render(
    <DataTable
      caption="Widths"
      columns={[{ id: 'upTo', header: 'Up to', cell: () => 1, width: '8rem' }]}
      rows={[{ id: 'a' }]}
      getRowId={(row) => row.id}
      emptyMessage="None"
    />,
  );
  const header = screen.getByRole('columnheader', { name: 'Up to' });
  expect(header.style.width).toBe('8rem');
  expect(header.className).toContain('whitespace-nowrap');
  // The table marks itself dense: the one place a compact button is 36px.
  expect(screen.getByRole('table').hasAttribute('data-dense')).toBe(true);
});

it('does not shade a ticked row whose checkbox is a setting', () => {
  const settings = [{ id: 'on', header: 'On', cell: () => <input type="checkbox" aria-label="Rule" defaultChecked /> }];
  const rowClass = (plainRows: boolean) => {
    const { container, unmount } = render(
      <DataTable
        caption="Rules"
        columns={settings}
        rows={[{ id: 'a' }]}
        getRowId={(r) => r.id}
        plainRows={plainRows}
        emptyMessage="None"
      />,
    );
    const found = container.querySelector('tbody tr')?.className ?? '';
    unmount();
    return found;
  };
  expect([rowClass(false).includes('has-checked'), rowClass(true).includes('has-checked')]).toEqual([true, false]);
});

// AIV-P1-690: a row that does nothing when clicked draws no hover ground, which read as a selection.
it('rows draw no hover highlight', () => {
  render(
    <DataTable
      caption="Competencies"
      columns={[{ id: 'name', header: 'Name', cell: (row: { id: string }) => row.id }]}
      rows={[{ id: 'Retrieval' }]}
      getRowId={(row) => row.id}
      emptyMessage="None"
    />,
  );
  expect(screen.getAllByRole('row')[1]?.className).not.toContain('hover:');
});

describe('Scenario: a nowrap column keeps its cells on one line (AIV-P1-694)', () => {
  it('sets whitespace-nowrap on the header and cells of a nowrap column only', () => {
    const cols: DataTableColumn<Application>[] = [
      { id: 'name', header: 'Candidate', cell: (r) => r.name },
      { id: 'backed', header: 'Backed', cell: (r) => r.backed, nowrap: true },
    ];
    render(
      <DataTable
        caption="Applications"
        columns={cols}
        rows={inbox.slice(0, 1)}
        getRowId={(r) => r.id}
        emptyMessage="None"
      />,
    );
    expect(screen.getByRole('columnheader', { name: 'Backed' }).className).toContain('whitespace-nowrap');
    expect(screen.getByRole('cell', { name: '52' }).className).toContain('whitespace-nowrap');
    expect(screen.getByRole('cell', { name: 'Fatima Al Hammadi' }).className).not.toContain('whitespace-nowrap');
  });
});

describe('a row that cannot be selected (AIV-P2-153)', () => {
  it('has no checkbox and is left out of "select all"', async () => {
    const onSelectedIdsChange = vi.fn();
    render(
      <DataTable
        caption="Applications"
        columns={columns}
        rows={inbox.slice(0, 2)}
        getRowId={(r) => r.id}
        emptyMessage="None"
        selection={{
          selectedIds: [],
          onSelectedIdsChange,
          allLabel: 'Select all',
          rowLabel: (r) => `Select ${r.name}`,
          isSelectable: (r) => r.id === 'a1',
        }}
      />,
    );
    expect(screen.queryByRole('checkbox', { name: 'Select Sneha Iyer' })).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    expect(onSelectedIdsChange).toHaveBeenCalledExactlyOnceWith(['a1']);
  });
});

// AIV-P1-760: a list page stays in place and only the table's rows scroll; rows are 44 px; a paged list keeps the
// height of 10 rows. The sizes are classes here and CSS in styles.css: jsdom lays nothing out, so the page is also
// checked by eye in the PR.
const pager = (pages: number) => (
  <Pager page={pages - 1} pages={pages} label="Pages" previousLabel="Previous" nextLabel="Next" status="" />
);

const listTable = (props: { fill?: boolean; loading?: boolean; rows?: Application[]; pages?: number }) =>
  render(
    <DataTable
      caption="Applications"
      columns={nameColumn(true)}
      rows={props.rows ?? inbox.slice(0, 3)}
      getRowId={(r) => r.id}
      emptyMessage="None"
      fill={props.fill ?? false}
      loading={props.loading ?? false}
      footer={pager(props.pages ?? 3)}
    />,
  );

describe('List pages (AIV-P1-760)', () => {
  it('a closed row is 44 px (36 px button, 4 above, 3 and the 1 px border below) and the header row 40 px', () => {
    listTable({});
    const cell = screen.getByRole('cell', { name: 'Fatima Al Hammadi' }).className.split(' ');
    expect(cell).toEqual(expect.arrayContaining(['h-11', 'pt-1', 'pb-0.75', 'border-b']));
    expect(cell).not.toContain('py-3.5');
    // 40 px: 20 px of label, 10 px above, 9 px and the border below.
    expect(screen.getByRole('columnheader', { name: 'Candidate' }).className.split(' ')).toEqual(
      expect.arrayContaining(['pt-2.5', 'pb-2.25', 'border-b']),
    );
  });

  it('only the rows scroll: the scroll box holds the table, its header sticks to the top, the pager is outside it', () => {
    const { container } = listTable({ fill: true });
    const box = container.querySelector('.overflow-auto');
    expect(container.firstElementChild?.hasAttribute('data-fill')).toBe(true);
    expect(box?.querySelector('thead')?.className.split(' ')).toEqual(expect.arrayContaining(['sticky', 'top-0']));
    // A focused control scrolls clear of the header and its ring; the card has a floor, under which the page scrolls.
    expect(box?.className.split(' ')).toEqual(expect.arrayContaining(['min-h-0', 'scroll-pt-13']));
    expect(container.firstElementChild?.className.split(' ')).toContain('lg:min-h-70');
    expect(box?.contains(screen.getByRole('navigation', { name: 'Pages' }))).toBe(false);
    // Printed, the whole table is.
    expect(box?.className).toContain('print:overflow-visible');
  });

  it('a table that is not the page’s list does not hold the page in place', () => {
    const { container } = listTable({});
    expect(container.querySelector('[data-fill]')).toBeNull();
    expect(container.firstElementChild?.className).not.toContain('lg:min-h-70');
  });

  it('a short last page keeps the height of 10 rows while the list has pages, with no extra row read out', () => {
    const { container } = listTable({ fill: true });
    // The Pager marks its steps; the space is the table's wrapper, never blank rows.
    expect(screen.getByRole('navigation', { name: 'Pages' }).hasAttribute('data-pager')).toBe(true);
    expect(container.firstElementChild?.className.split(' ')).toContain('group/table');
    expect(screen.getByRole('table').parentElement?.className).toContain('group-has-data-pager/table:min-h-121');
    expect(screen.getAllByRole('row')).toHaveLength(4);
  });

  it('a list of one page has no pager steps, so nothing holds its height', () => {
    listTable({ fill: true, pages: 1 });
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.getByRole('table').parentElement?.className.split(' ')).not.toContain('min-h-121');
  });

  it('the page’s list keeps that height while it loads; an embedded table does not', () => {
    const { unmount } = listTable({ fill: true, loading: true, pages: 1 });
    expect(screen.getByRole('table').parentElement?.className.split(' ')).toContain('min-h-121');
    unmount();
    listTable({ loading: true, pages: 1 });
    expect(screen.getByRole('table').parentElement?.className.split(' ')).not.toContain('min-h-121');
  });

  it('the page frame is held from 1024 px, on screen only (layout itself is measured in a browser, not here)', () => {
    const css = readFileSync(join(__dirname, 'styles.css'), 'utf8');
    const start = css.indexOf('[data-page-scroll] {');
    expect(css.lastIndexOf('@media', start)).toBe(css.lastIndexOf('@media screen and (width >= 64rem)', start));
  });
});

// AIV-P1-801, R17: a sticky cell keeps its menu in its own layer, so the next row's details were drawn over it.
it('a row’s actions cell rises above the rows after it while its menu is open', () => {
  render(
    <DataTable
      caption="Applications"
      columns={[
        ...nameColumn(false),
        { id: 'actions', header: 'Actions', actions: true, cell: () => <button aria-expanded="true">Open</button> },
      ]}
      rows={inbox.slice(0, 1)}
      getRowId={(r) => r.id}
      emptyMessage="None"
    />,
  );
  const cell = screen.getByRole('button', { name: 'Open' }).closest('td');
  expect(cell?.className).toContain('has-aria-expanded:z-10');
});
