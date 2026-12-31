// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { radarShape, type NeedRow } from '../domain/needs.ts';
import { AgainstNeed } from './AgainstNeed.tsx';

// AIV-P1-044: the ticket's scenarios on Sara as the Candidate artboard draws her; the e2e seed gives her other levels.
// Synthetic cast only (docs/00-product/personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const rows = (levels: [name: string, proven: number, claimed: number, needed: number][]): NeedRow[] =>
  levels.map(([name, proven, claimed, needed]) => ({ competencyId: name, name, proven, claimed, needed }));
const SARA = rows([
  ['LLM systems in production', 5, 5, 4],
  ['Retrieval and evaluation', 5, 5, 4],
  ['Python service engineering', 3, 4, 3],
  ['Product judgement', 3, 4, 3],
  ['Cost and reliability', 1, 4, 2],
  ['Arabic and bilingual NLP', 0, 4, 2],
]);
const show = (needs: NeedRow[]) =>
  render(
    <IntlProvider {...intl}>
      <AgainstNeed rows={needs} />
    </IntlProvider>,
  );
const showBars = () => userEvent.click(screen.getByRole('button', { name: 'Show level bars' }));
const rowOf = (name: string) => {
  const row = screen.getAllByRole('listitem').find((li) => li.textContent.startsWith(name));
  if (!row) throw new Error(`no row for ${name}`);
  return row;
};

// AIV-P1-257 "A needed-level row says 'Not inspected yet' only when nothing was inspected".
const QA = (inspected: boolean[]): NeedRow[] =>
  rows([
    ['Test automation frameworks', 0, 4, 4],
    ['API and contract testing', 0, 0, 3],
    ['CI pipeline ownership', 1, 1, 3],
    ['Performance testing', 0, 2, 3],
  ]).map((row, i) => ({ ...row, inspected: inspected[i] ?? true }));
const chipOf = (name: string) => rowOf(name).querySelector('.need-columns')?.lastElementChild as HTMLElement;
/** What must not change with the wording: the count, every bar's text and the footnote. */
const read = () => ({
  heading: screen.getByRole('heading', { level: 3 }).textContent,
  bars: screen.getAllByRole('img').map((img) => img.getAttribute('aria-label')),
  footnote: screen.getByText(/^Green is covered/).textContent,
});

describe('Feature: Against what the job needs', () => {
  it.each([
    ['LLM systems in production', 'Backed 5 of 5 · job needs Advanced (4 of 5)', 'Meets target'],
    ['Python service engineering', 'Backed 3 of 5 · job needs Proficient (3 of 5)', 'Meets target'],
    ['Cost and reliability', 'Backed 1 of 5 · job needs Developing (2 of 5)', '1 short, claimed'],
    ['Arabic and bilingual NLP', 'Backed 0 of 5 · job needs Developing (2 of 5)', '2 short, claimed'],
  ])("Scenario Outline: Sara's competencies: %s shows %s and %s", async (name, line, verdict) => {
    show(SARA);
    await showBars();
    expect(rowOf(name).textContent).toBe(name + line + verdict);
  });

  it('Scenario: Summary count, with the legend and the footnote', async () => {
    show(SARA);
    await showBars();
    const section = screen.getByRole('region', { name: 'Against what the job needs' });
    expect(within(section).getByRole('heading', { level: 3 }).textContent).toBe(
      'At the needed level on 4 of 6 competencies',
    );
    for (const legend of ['Covered by evidence', 'Claim, counts 0', 'What the job needs'])
      expect(within(section).getByText(legend, { exact: true })).toBeTruthy();
    expect(
      within(section).getByText(
        'Green is covered by evidence, stripes are a claim, and the solid line marks the level the job needs. The two gaps would close if their claims hold.',
      ),
    ).toBeTruthy();
  });

  it('AIV-P1-690: the legend stands under the chart, before the list of what was not inspected', () => {
    show(SARA);
    const chart = screen.getByRole('group', { name: /^Radar of 6 competencies/ });
    const legend = screen.getByText('What the job needs', { exact: true }).closest('ul');
    expect(chart.closest('div')?.nextElementSibling).toBe(legend);
    expect(document.querySelector('[data-part="need"]')?.getAttribute('class')).toContain('stroke-text');
  });

  it('Scenario: Screen reader text: every bar and the radar have a text equivalent that names the competency', async () => {
    show(SARA);
    const radar = screen.getByRole('group', { name: /^Radar of 6 competencies/ }).getAttribute('aria-label');
    await showBars();
    const bars = screen
      .getAllByRole('img')
      .filter((img) => img.tagName === 'SPAN')
      .map((img) => img.getAttribute('aria-label'));
    expect(bars).toEqual([
      'LLM systems in production: backed 5, claimed 5, job needs Advanced (4 of 5)',
      'Retrieval and evaluation: backed 5, claimed 5, job needs Advanced (4 of 5)',
      'Python service engineering: backed 3, claimed 4, job needs Proficient (3 of 5)',
      'Product judgement: backed 3, claimed 4, job needs Proficient (3 of 5)',
      'Cost and reliability: backed 1, claimed 4, job needs Developing (2 of 5)',
      'Arabic and bilingual NLP: backed 0, claimed 4, job needs Developing (2 of 5)',
    ]);
    expect(radar).toBe(`Radar of 6 competencies. ${bars.join('; ')}`);
  });

  it('Scenario: A gap with no claim reads "Below target", and the footnote promises nothing', () => {
    show(rows([['Cost and reliability', 1, 1, 3]]));
    expect(rowOf('Cost and reliability').textContent).toBe(
      'Cost and reliabilityBacked 1 of 5 · job needs Proficient (3 of 5)Below target',
    );
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('At the needed level on 0 of 1 competency');
    expect(screen.queryByText(/would close/)).toBeNull();
    // Fewer than three competencies enclose no shape: no radar, no legend, no "backed shape" sentence.
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(document.querySelector('svg[role="group"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /Show/ })).toBeNull();
  });

  // SAFETY: mutation check (backed evidence never reads "Claim only"): the two claimed labels set to "Claim only" -> the
  // "Cost and reliability" and "Performance testing" rows failed.
  // SAFETY: mutation check: `row.inspected === false ?` -> `row.proven === 0 ?` (the label applied whenever proven is
  // 0) -> the "Performance testing" row failed (a work sample at level 0 read "Not inspected yet · claimed")
  // SAFETY: mutation check: `row.inspected === false` -> `false` on notInspectedLabel -> the two "Not inspected yet"
  // rows failed
  it.each([
    ['Test automation frameworks', 'Not inspected yet · claimed', 'text-text-2'],
    ['API and contract testing', 'Not inspected yet', 'text-text-2'],
    ['CI pipeline ownership', 'Below target', 'text-text-2'],
    ['Performance testing', '3 short, partly claimed', 'text-warn-text'],
  ])('Scenario Outline: %s reads "%s", with an icon and its tone', async (name, verdict, tone) => {
    show(QA([false, false, true, true]));
    await showBars();
    const chip = chipOf(name);
    expect(chip.textContent).toBe(verdict);
    expect(chip.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(chip.className.split(' ')).toContain(tone);
  });

  it('Scenario: The counts do not change: 0 of 4, the bars and the footnote read as with "N short"', async () => {
    show(QA([true, true, true, true]));
    await showBars();
    const before = read();
    cleanup();
    show(QA([false, false, true, true]));
    await showBars();
    expect(read()).toEqual(before);
    expect(before.heading).toBe('At the needed level on 0 of 4 competencies');
    expect(before.footnote).toContain('1 of the 4 gaps would close if their claims hold.');
  });

  it('says how many gaps would close when only some claims reach the need', () => {
    show(
      rows([
        ['Cost and reliability', 1, 4, 2],
        ['Arabic and bilingual NLP', 0, 1, 2],
        ['Product judgement', 3, 3, 3],
      ]),
    );
    expect(screen.getByText(/would close/).textContent).toContain('1 of the 2 gaps would close if their claims hold.');
  });

  it('the radar breaks a long competency name over two lines on its axis and keeps it whole in its row', async () => {
    show(SARA);
    const radar = screen.getByRole('group', { name: /^Radar of/ });
    const label = [...radar.querySelectorAll('text')].find((text) => text.textContent.startsWith('Python'));
    // AIV-P1-165 §11: every word is on the axis, never cut off at the chart's edge.
    expect([...(label?.querySelectorAll('tspan') ?? [])].map((line) => line.textContent)).toEqual([
      'Python service ',
      'engineering',
    ]);
    // AIV-P1-388: the line break is a word break in the text, never "serviceengineering".
    expect(label?.textContent).toBe('Python service engineering');
    await showBars();
    expect(rowOf('Python service engineering')).toBeTruthy();
  });

  // AIV-P1-172 "Axis labels give the full name": each label is a tab stop with a title and accessible name in full.
  it('Scenario: Axis labels give the full name, focusable, and the radar names every competency in full', () => {
    const long = rows([
      ['LLM system deployment and reliability', 1, 3, 4],
      ['Cloud infrastructure management', 2, 2, 3],
      ['Retrieval and search', 0, 0, 2],
    ]);
    show(long);
    const radar = screen.getByRole('group', { name: /^Radar of 3 competencies/ });
    const label = within(radar).getByRole('img', { name: 'LLM system deployment and reliability' });
    expect(label.getAttribute('tabindex')).toBe('0');
    expect(label.querySelector('title')?.textContent).toBe('LLM system deployment and reliability');
    expect([...label.querySelectorAll('tspan')].map((line) => line.textContent)).toEqual([
      'LLM system ',
      'deployment and ',
      'reliability',
    ]);
    expect(radar.textContent).not.toContain('…');
    for (const { name } of long) expect(radar.getAttribute('aria-label')).toContain(name);
  });

  // AIV-P1-172 "The claimed outline is a whole shape".
  it('Scenario: The claimed outline is one closed shape through max(proven, claimed), with a dot where a claim is above', () => {
    const sara = rows(
      [1, 2, 0, 3, 1, 2].map((proven, i) => [`Competency ${i + 1}`, proven, [3, 2, 0, 3, 4, 2][i] ?? 0, 3]),
    );
    show(sara);
    const radar = screen.getByRole('group', { name: /^Radar of/ });
    const claimed = radar.querySelector('polygon[data-part="claimed"]');
    expect(claimed?.getAttribute('points')).toBe(radarShape([3, 2, 0, 3, 4, 2]));
    // Claims above proven on the first and fifth axes only.
    expect([...radar.querySelectorAll('circle')].map((c) => `${c.getAttribute('cx')},${c.getAttribute('cy')}`)).toEqual(
      [radarShape([3, 0, 0, 0, 0, 0]).split(' ')[0], radarShape([0, 0, 0, 0, 4, 0]).split(' ')[4]],
    );
  });
});

// AIV-P1-455: a competency nothing was inspected for asks the candidate for that competency, from its own row.
describe('Scenario: A competency with nothing inspected opens a request for that competency', () => {
  // SAFETY: mutation check: offered the button on every row (dropped `row.inspected === false`) -> this test failed
  it('"Request evidence for …" on the rows nothing was inspected for and below their need, and none elsewhere', async () => {
    const onRequest = vi.fn();
    render(
      <IntlProvider {...intl}>
        <AgainstNeed rows={QA([false, false, true, true])} onRequest={onRequest} />
      </IntlProvider>,
    );
    const buttons = screen.getAllByRole('button', { name: /^Request evidence for / });
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Request evidence for Test automation frameworks',
      'Request evidence for API and contract testing',
    ]);
    await userEvent.click(buttons[1] as HTMLElement);
    expect(onRequest).toHaveBeenCalledWith('API and contract testing');
  });

  // AIV-P1-783 (F95).
  it('says the candidate cannot share it in place of asking again, in both views', async () => {
    const needs = QA([false, false, true, true]).map((need, i) =>
      i === 0 ? { ...need, notShared: true as const } : need,
    );
    render(
      <IntlProvider {...intl}>
        <AgainstNeed rows={needs} onRequest={vi.fn()} />
      </IntlProvider>,
    );
    for (const view of ['radar', 'bars']) {
      if (view === 'bars') await showBars();
      expect(rowOf('Test automation frameworks').textContent).toContain(
        'The candidate cannot share evidence for this.',
      );
      expect(screen.queryByRole('button', { name: 'Request evidence for Test automation frameworks' })).toBeNull();
      screen.getByRole('button', { name: 'Request evidence for API and contract testing' });
    }
  });

  it('offers none to a member who may not request evidence', () => {
    show(QA([false, false, false, false]));
    expect(screen.queryByRole('button', { name: /Request evidence/ })).toBeNull();
  });
});

// AIV-P1-511, AIV-P1-530: with fewer than three competencies there is no radar and no switch, only the bars.
describe('Scenario: Fewer than three competencies show only the level bars', () => {
  it('lists the bars under the title, with no radar and no switch button', () => {
    show(QA([true, true, true, true]).slice(0, 2));
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('At the needed level on 0 of 2 competencies');
    expect(document.querySelector('svg[role="group"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Show/ })).toBeNull();
  });
});

describe('Scenario: The radar is the default and switches to level bars and back', () => {
  it('toggles by keyboard with focus kept on the button, and starts on the radar again', async () => {
    const view = show(SARA);
    expect(screen.getByRole('group', { name: /^Radar of 6/ })).toBeTruthy();
    expect(screen.queryByText(/^At the needed level/)).toBeNull();
    const button = screen.getByRole('button', { name: 'Show level bars' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('At the needed level on 4 of 6 competencies');
    expect(screen.queryByRole('group', { name: /^Radar of/ })).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-label')).toBe('Show radar');
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('group', { name: /^Radar of 6/ })).toBeTruthy();
    view.unmount();
    show(SARA);
    expect(screen.getByRole('group', { name: /^Radar of 6/ })).toBeTruthy();
  });

  it('offers "Request evidence" in the radar view too, on the competencies nothing was inspected for', () => {
    render(
      <IntlProvider {...intl}>
        <AgainstNeed rows={QA([false, false, true, true])} onRequest={vi.fn()} />
      </IntlProvider>,
    );
    expect(screen.getAllByRole('button', { name: /^Request evidence for / })).toHaveLength(2);
  });

  // SAFETY: mutation check: drew the covered polygon and bar to max(proven, claimed) -> this test failed
  it('a claim-only competency adds nothing to the covered shape or bar (AGENTS.md 1.6)', async () => {
    const claimOnly = rows([
      ['Test automation frameworks', 0, 4, 4],
      ['API and contract testing', 0, 3, 3],
      ['CI pipeline ownership', 0, 5, 3],
    ]);
    show(claimOnly);
    const radar = screen.getByRole('group', { name: /^Radar of/ });
    expect(radar.querySelector('[data-part="covered"]')?.getAttribute('points')).toBe(radarShape([0, 0, 0]));
    expect(radar.querySelector('[data-part="claimed"]')?.getAttribute('points')).toBe(radarShape([4, 3, 5]));
    await showBars();
    for (const bar of document.querySelectorAll<HTMLElement>('.score-covered.absolute'))
      expect(bar.style.width).toBe('0%');
    expect(document.querySelectorAll('.score-covered.absolute')).toHaveLength(3);
  });
});

// AIV-P1-530: on a phone the wide chart is scaled to under half, which left its labels unreadable.
describe('Scenario: Axis labels stay readable at phone width', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('a narrow card draws a narrow chart: labels at least 11 px on screen, every name whole', () => {
    const width = 318; // the chart's room in the card at 390 px
    vi.stubGlobal(
      'ResizeObserver',
      class {
        report: (entries: { contentRect: { width: number } }[]) => void;
        constructor(report: (entries: { contentRect: { width: number } }[]) => void) {
          this.report = report;
        }
        observe() {
          this.report([{ contentRect: { width } }]);
        }
        disconnect() {}
      },
    );
    const names = [
      'LLM system deployment and reliability',
      'Cloud infrastructure and cost',
      'Evaluation and observability',
      'Python in production',
      'Data retrieval',
      'Communication',
    ];
    show(rows(names.map((name) => [name, 2, 3, 4])));
    const radar = screen.getByRole('group', { name: /^Radar of/ });
    const [, , boxWidth = 0] = (radar.getAttribute('viewBox') ?? '').split(' ').map(Number);
    for (const text of radar.querySelectorAll('text'))
      expect((Number(text.getAttribute('font-size')) * width) / boxWidth).toBeGreaterThanOrEqual(11);
    expect([...radar.querySelectorAll('text')].map((t) => t.textContent)).toEqual(names);
  });
});
