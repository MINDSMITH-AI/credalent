// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  aiPeriod,
  type CostView,
  type QualityRow,
  type QualityView,
  type ReleaseRow,
  type Tile,
} from '../domain/ai.ts';
import { AiCost, AiFilters, AiQuality, AiReleases, AiSectionError, AiSectionLoading } from './AiReport.tsx';

// AIV-P2-253: the sections of "AI quality, cost and use" in their states. Synthetic workspaces (personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const draw = (ui: ReactNode) => render(<IntlProvider {...intl}>{ui}</IntlProvider>);

const none: Tile = { rate: { kind: 'none' }, part: null, total: null, change: { kind: 'none' } };
const row = (n: number, over: Partial<QualityRow> = {}): QualityRow => ({
  key: `task.number${n}@1`,
  task: `task.number${n}`,
  version: '@1',
  requests: n,
  rejected: { kind: 'percent', value: n },
  verdicts: null,
  helpful: { kind: 'none' },
  overridden: null,
  detail: {
    rejectedSchema: n,
    rejectedCitation: 0,
    secondAsks: 0,
    contentFiltered: 0,
    fallbacks: 0,
    notHelpful: { kind: 'none' },
    corrected: { kind: 'none' },
    reasons: [],
  },
  ...over,
});
const quality = (over: Partial<QualityView> = {}): QualityView => ({
  helpful: none,
  overridden: none,
  rejected: none,
  moved: none,
  rows: [],
  countedSince: null,
  ...over,
});
// The tiles come before the tables, whose headers may repeat a tile's label.
const tileOf = (label: string) => screen.getAllByText(label)[0]?.closest('div') as HTMLElement;

describe('AiFilters', () => {
  it('Scenario: The page opens on the last 30 days for all workspaces: the dates, "days in UTC" and both pickers', () => {
    draw(
      <AiFilters
        address={{ days: 30, workspaceId: null }}
        period={aiPeriod(new Date('2027-01-05T10:00:00Z'), 30)}
        workspaces={[{ id: 'w1', name: 'Meridian Talent' }]}
      />,
    );
    expect(screen.getByText('7 Dec 2026 to 5 Jan 2027, days in UTC.')).toBeTruthy();
    const form = screen.getByRole('form', { name: 'Period and workspace' });
    // A plain GET form: the address holds the days and the workspace's opaque id, never its name.
    expect(form.getAttribute('method')).toBe('get');
    expect(
      [...form.querySelectorAll('input[type=hidden]')].map((i) => [
        i.getAttribute('name'),
        (i as HTMLInputElement).value,
      ]),
    ).toEqual([
      ['days', '30'],
      ['workspace', ''],
    ]);
    expect(within(form).getByRole('button', { name: 'Show' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'What it costs' }).getAttribute('href')).toBe('#ai-cost');
  });
});

describe('AiQuality', () => {
  it('Scenario: Nothing has happened yet: every tile reads "Not yet available", none reads 0, and the table says what will fill it', () => {
    draw(<AiQuality view={quality()} />);
    expect(screen.getAllByText('Not yet available')).toHaveLength(4);
    expect(screen.queryByText(/\b0\s?%/)).toBeNull();
    expect(
      screen.getByText('No AI call or verdict in this period. Each task appears here with its first call.'),
    ).toBeTruthy();
  });

  it('a tile reads its rate, the counts behind it, Observed and its change in words; too few reads in words', () => {
    draw(
      <AiQuality
        view={quality({
          helpful: { rate: { kind: 'percent', value: 78 }, part: 36, total: 46, change: { kind: 'points', value: 4 } },
          rejected: {
            rate: { kind: 'percent', value: 3 },
            part: 21,
            total: 700,
            change: { kind: 'points', value: -1 },
          },
          overridden: { rate: { kind: 'few' }, part: null, total: null, change: { kind: 'none' } },
        })}
      />,
    );
    const helpful = tileOf('Helpful');
    expect(helpful.textContent).toContain('78%');
    expect(helpful.textContent).toContain('36 of 46');
    expect(helpful.textContent).toContain('up 4 points on the period before');
    expect(within(helpful).getByText('Observed')).toBeTruthy();
    expect(tileOf('Rejected answers').textContent).toContain('down 1 point on the period before');
    expect(tileOf('Overridden').textContent).toContain('Too few to show');
  });

  it('Scenario: The ledger started inside the period: says since when, and no tile shows a change', () => {
    draw(
      <AiQuality
        view={quality({
          countedSince: '2027-01-02',
          // The verdicts are older than the ledger, but the page says nothing is compared: no tile shows a change.
          helpful: { rate: { kind: 'percent', value: 78 }, part: 36, total: 46, change: { kind: 'points', value: 4 } },
          rejected: { rate: { kind: 'percent', value: 3 }, part: 21, total: 700, change: { kind: 'none' } },
        })}
      />,
    );
    expect(screen.getByText(/^Counted since 2 Jan 2027\./)).toBeTruthy();
    expect(tileOf('Rejected answers').textContent).not.toContain('period before');
    expect(tileOf('Helpful').textContent).not.toContain('period before');
  });

  it('Scenario: A task nobody can rate: an em dash under "Helpful", read out as "Not yet available"', () => {
    // A second task has verdicts, so the verdict columns are shown and the mapping row has nothing under them.
    draw(
      <AiQuality
        view={quality({
          rows: [
            row(4, { overridden: { kind: 'percent', value: 9 } }),
            row(3, { verdicts: 46, helpful: { kind: 'percent', value: 78 } }),
          ],
        })}
      />,
    );
    const cells = within(screen.getByRole('table', { name: 'AI quality by task and prompt version' })).getAllByRole(
      'cell',
    );
    const helpful = cells[5] as HTMLElement;
    expect(helpful.querySelector('[aria-hidden="true"]')?.textContent).toBe('—');
    expect(within(helpful).getByText('Not yet available').className).toContain('sr-only');
    expect(cells[3]?.textContent).toBe('4%');
    expect(cells[6]?.textContent).toBe('9%');
  });

  it('leaves out the columns with nothing on any row, and says so once above the table', () => {
    draw(<AiQuality view={quality({ rows: [row(4)] })} />);
    const table = screen.getByRole('table', { name: 'AI quality by task and prompt version' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent?.replace('Observed', '')),
    ).toEqual(['Task', 'Prompt', 'Requests', 'Rejected', 'Details']);
    expect(
      screen.getByText('No AI output was rated in this period, so the verdict columns are left out.'),
    ).toBeTruthy();
    expect(screen.getByText('No mapping ran in this period, so the overridden column is left out.')).toBeTruthy();
  });

  // SAFETY: mutation check: said "No mapping ran" whenever no row had an overridden figure -> this test failed
  it('with a mapping row but no overridden figure (the release read failed), says the figures did not load, never that no mapping ran', () => {
    draw(
      <AiQuality
        view={quality({ rows: [row(4, { task: 'evidence.mapToCompetency', key: 'evidence.mapToCompetency@9' })] })}
      />,
    );
    expect(screen.getByText('We could not load the overridden figures. Try again.')).toBeTruthy();
    expect(screen.queryByText(/No mapping ran in this period/)).toBeNull();
  });

  it('shows ten rows a page, sorts on a number column, and opens one row at a time behind an arrow that names it', () => {
    draw(<AiQuality view={quality({ rows: Array.from({ length: 12 }, (_, i) => row(i + 1)) })} />);
    const table = screen.getByRole('table', { name: 'AI quality by task and prompt version' });
    const tasks = () => [...table.querySelectorAll('tbody code')].map((c) => c.textContent);
    expect(tasks()).toHaveLength(10);
    expect(screen.getByText('Page 1 of 2')).toBeTruthy();

    // As given, the rows are in the view's order; a press sorts by requests, a second press the other way.
    fireEvent.click(within(table).getByRole('button', { name: /Requests/ }));
    const once = tasks()[0];
    fireEvent.click(within(table).getByRole('button', { name: /Requests/ }));
    expect([once, tasks()[0]].toSorted()).toEqual(['task.number1', 'task.number12']);
    if (tasks()[0] !== 'task.number12') fireEvent.click(within(table).getByRole('button', { name: /Requests/ }));

    const arrow = screen.getByRole('button', { name: 'Show details: task.number12 @1' });
    expect(arrow.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(arrow);
    expect(screen.getByRole('button', { name: 'Hide details: task.number12 @1' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    expect(screen.getByText('Rejected for the schema').nextElementSibling?.textContent).toBe('12');
    // Opening another closes the first.
    fireEvent.click(screen.getByRole('button', { name: 'Show details: task.number11 @1' }));
    expect(screen.getAllByText('Rejected for the schema')).toHaveLength(1);
    expect(screen.getByText('Rejected for the schema').nextElementSibling?.textContent).toBe('11');
  });
});

const release = (over: Partial<ReleaseRow> = {}): ReleaseRow => ({
  key: 'r1',
  releasedOn: '2026-12-31',
  task: 'evidence.mapToCompetency',
  from: '@8',
  to: '@9',
  people: { remapped: 44, compared: 42, moved: 18, largest: { from: 10, to: 14 } },
  workspaces: [
    { id: 'w2', name: 'Gulf Talent Partners', people: 'too_few' },
    {
      id: 'w1',
      name: 'Meridian Talent',
      people: { remapped: 44, compared: 42, moved: 18, median: 3, largest: { from: 10, to: 14 } },
    },
  ],
  ...over,
});

describe('AiReleases', () => {
  it('Scenario: After the release of 31 Dec 2026: the row, and one line per workspace behind its arrow', () => {
    draw(<AiReleases rows={[release()]} />);
    const table = screen.getByRole('table', { name: 'Prompt and model releases' });
    expect(
      within(table)
        .getAllByRole('cell')
        .slice(0, 8)
        .map((c) => c.textContent),
    ).toEqual(['31 Dec 2026', 'evidence.mapToCompetency', '@8', '@9', '44', '42', '18', '10 to 14 points']);
    fireEvent.click(screen.getByRole('button', { name: 'Show details: evidence.mapToCompetency @8 @9' }));
    const lines = screen.getByRole('table', { name: 'evidence.mapToCompetency @8 to @9, by workspace' });
    const [gulf, meridian] = within(lines).getAllByRole('row').slice(1);
    // Scenario: Fewer than five people: "Too few to show" once, and no count beside it.
    expect(
      within(gulf as HTMLElement)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['Gulf Talent Partners', 'Too few to show', '—', '—', '—', '—']);
    expect(
      within(meridian as HTMLElement)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['Meridian Talent', '44', '42', '18', '3 points', '10 to 14 points']);
  });

  it('says once that a new prompt version of another task is not listed, and that the median is per workspace', () => {
    draw(<AiReleases rows={[release()]} />);
    expect(screen.getByText(/A new prompt version of any other task is not listed yet/)).toBeTruthy();
    expect(screen.getByText(/The median move is given per workspace/)).toBeTruthy();
  });

  it('with fewer than 5 moved, the largest move and the median read "Too few to show"; with nobody moved, "Not yet available"', () => {
    draw(
      <AiReleases
        rows={[
          release({
            people: { remapped: 44, compared: 42, moved: 2, largest: null },
            workspaces: [
              {
                id: 'w1',
                name: 'Meridian Talent',
                people: { remapped: 30, compared: 30, moved: 2, median: null, largest: null },
              },
              {
                id: 'w3',
                name: 'Sample Logistics LLC',
                people: { remapped: 14, compared: 12, moved: 0, median: null, largest: null },
              },
            ],
          }),
        ]}
      />,
    );
    const table = screen.getByRole('table', { name: 'Prompt and model releases' });
    expect(within(table).getAllByRole('cell')[7]?.textContent).toBe('Too few to show');
    fireEvent.click(screen.getByRole('button', { name: 'Show details: evidence.mapToCompetency @8 @9' }));
    const lines = within(screen.getByRole('table', { name: 'evidence.mapToCompetency @8 to @9, by workspace' }))
      .getAllByRole('row')
      .slice(1)
      .map((r) =>
        within(r)
          .getAllByRole('cell')
          .slice(4)
          .map((c) => c.textContent),
      );
    expect(lines).toEqual([
      ['Too few to show', 'Too few to show'],
      ['—Not yet available', '—Not yet available'],
    ]);
  });

  it('a release with every workspace under the floor reads "Too few to show", never a count', () => {
    draw(<AiReleases rows={[release({ people: 'too_few' })]} />);
    const table = screen.getByRole('table', { name: 'Prompt and model releases' });
    expect(within(table).getAllByText('Too few to show')).toHaveLength(4);
    expect(within(table).queryByText('44')).toBeNull();
  });

  it('with no release, says in one sentence what will fill the table', () => {
    draw(<AiReleases rows={[]} />);
    expect(
      screen.getByText('No release yet. A new prompt version or model appears here with its first run.'),
    ).toBeTruthy();
  });
});

const costs = (over: Partial<CostView> = {}): CostView => ({
  costMicros: 6_200_000,
  perPerson: { kind: 'micros', value: 50_000 },
  perPack: { kind: 'micros', value: 885_714 },
  cached: { kind: 'percent', value: 31 },
  byTask: [
    {
      task: 'evidence.mapToCompetency',
      requests: 210,
      inputTokens: 840_000,
      outputTokens: 105_000,
      cached: { kind: 'percent', value: 38 },
      costMicros: 410_000,
      days: [{ day: '2027-01-04', requests: 210, inputTokens: 840_000, outputTokens: 105_000, costMicros: 410_000 }],
    },
  ],
  byWorkspace: [
    {
      id: 'w1',
      name: 'Meridian Talent',
      requests: 200,
      costMicros: 6_000_000,
      perPerson: { kind: 'micros', value: 50_000 },
      budgetDays: 1,
    },
    {
      id: 'w2',
      name: 'Gulf Talent Partners',
      requests: 10,
      costMicros: 200_000,
      perPerson: { kind: 'few' },
      budgetDays: 0,
    },
  ],
  countedSince: null,
  partial: false,
  ...over,
});

describe('AiCost', () => {
  it('Scenario: The cost says it is an estimate: each money tile reads Projection and "Estimate from list prices"', () => {
    draw(<AiCost view={costs()} />);
    expect(screen.getByText('Estimates from list prices, in USD. Not a bill.')).toBeTruthy();
    for (const [label, value] of [
      ['Estimated cost', 'USD 6.20'],
      ['Per person assessed', 'USD 0.05'],
      ['Per decision pack', 'USD 0.89'],
    ] as const) {
      const tile = tileOf(label);
      expect(tile.textContent).toContain(value);
      expect(within(tile).getByText('Projection')).toBeTruthy();
      expect(tile.textContent).toContain('Estimate from list prices');
    }
    expect(within(tileOf('Cached input')).getByText('Observed')).toBeTruthy();
    expect(tileOf('Cached input').textContent).toContain('31%');
  });

  it('lists the cost by task with a row per day behind the arrow', () => {
    draw(<AiCost view={costs()} />);
    const table = screen.getByRole('table', { name: 'Estimated cost by task' });
    expect(
      within(table)
        .getAllByRole('cell')
        .slice(0, 6)
        .map((c) => c.textContent),
    ).toEqual(['evidence.mapToCompetency', '210', '840,000', '105,000', '38%', 'USD 0.41']);
    fireEvent.click(screen.getByRole('button', { name: 'Show details: evidence.mapToCompetency' }));
    expect(
      within(screen.getByRole('table', { name: 'evidence.mapToCompetency, by day' })).getByText('4 Jan 2027'),
    ).toBeTruthy();
  });

  it('Scenario: Spend with no action after it: "By workspace" says once what is not recorded, and withholds a small workspace\'s figure', () => {
    draw(<AiCost view={costs()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'By workspace' }));
    expect(screen.getByText(/opening a profile is not recorded/)).toBeTruthy();
    const rows = within(screen.getByRole('table', { name: 'Estimated cost by workspace' }))
      .getAllByRole('row')
      .slice(1);
    expect(
      rows.map((r) =>
        within(r)
          .getAllByRole('cell')
          .map((c) => c.textContent),
      ),
    ).toEqual([
      ['Meridian Talent', '200', 'USD 6.00', 'USD 0.05', '1'],
      // Fewer than five people: the figure is withheld, the requests and the cost are shown.
      ['Gulf Talent Partners', '10', 'USD 0.20', 'Too few to show', '0'],
    ]);
  });

  it('a ledger that began inside the period says why there is no cost per person, and a cost under a cent never reads as free', () => {
    const view = costs({ perPerson: { kind: 'none' }, perPack: { kind: 'none' }, partial: true });
    view.byTask[0] = { ...(view.byTask[0] as CostView['byTask'][number]), costMicros: 4_000 };
    draw(<AiCost view={view} />);
    expect(screen.getByText(/^The cost per person and per pack are not yet available/)).toBeTruthy();
    const cells = within(screen.getByRole('table', { name: 'Estimated cost by task' })).getAllByRole('cell');
    expect(cells[5]?.textContent).toBe('under USD 0.01');
  });

  it('with nothing counted, every tile reads "Not yet available" and none reads USD 0.00', () => {
    draw(
      <AiCost
        view={costs({
          costMicros: null,
          perPerson: { kind: 'none' },
          perPack: { kind: 'none' },
          cached: { kind: 'none' },
          byTask: [],
          byWorkspace: [],
        })}
      />,
    );
    expect(screen.getAllByText('Not yet available')).toHaveLength(4);
    expect(screen.queryByText(/USD 0\.00/)).toBeNull();
    expect(screen.getByText('No AI call in this period. Each task appears here with its first call.')).toBeTruthy();
  });
});

describe('Scenario: Loading, and one section that fails', () => {
  it('a failed section says so with "Try again", which calls back', () => {
    const retry = vi.fn();
    draw(<AiSectionError section="cost" onRetry={retry} />);
    expect(screen.getByRole('alert').textContent).toBe('We could not load the costs. Try again.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('a loading section has a status line and a busy skeleton in the shape of its tiles and rows', () => {
    const { container } = draw(<AiSectionLoading section="cost" />);
    expect(screen.getByRole('status').textContent).toBe('Loading the costs…');
    expect(container.querySelector('[aria-busy="true"]')?.children).toHaveLength(5);
  });
});

describe('accessibility', () => {
  it('the three sections with open rows, and the filters, have no axe violation', async () => {
    const { container } = draw(
      <>
        <AiFilters
          address={{ days: 30, workspaceId: null }}
          period={aiPeriod(new Date('2027-01-05T10:00:00Z'), 30)}
          workspaces={[{ id: 'w1', name: 'Meridian Talent' }]}
        />
        <AiQuality view={quality({ rows: [row(4)] })} />
        <AiReleases rows={[release()]} />
        <AiCost view={costs()} />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show details: task.number4 @1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show details: evidence.mapToCompetency @8 @9' }));
    const found = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
});
