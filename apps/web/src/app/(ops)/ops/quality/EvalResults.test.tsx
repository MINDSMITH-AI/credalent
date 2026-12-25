// @vitest-environment jsdom
import { evalSummary, type EvalGate, type EvalSummary, type EvalTask } from '@credalent/ai/eval-summary';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { evalView } from '@/features/ops/domain/evalResults.ts';
import { EvalClient } from './EvalClient.tsx';

// AIV-P1-741: "AI eval set" in its states, with its controller (components may not import hooks, ADR-003). The live figures are synthetic: no live run is committed.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const draw = (summary: EvalSummary) =>
  render(
    <IntlProvider {...intl}>
      <EvalClient view={evalView(summary)} />
    </IntlProvider>,
  );

const gate = (name: EvalGate['gate'], value: number, runsPassed?: number) => ({
  gate: name,
  group: false,
  value,
  threshold: 1,
  ...(runsPassed !== undefined && { runsPassed }),
});
const task = (name: string, over: Partial<EvalTask> = {}): EvalTask => ({
  task: name,
  promptVersion: `${name}@2`,
  deployment: 'gpt-main',
  cases: 25,
  pairCases: 0,
  passed: true,
  gates: [gate('safety', 1)],
  ...over,
});
const head = { at: '2026-12-24T08:00:00.000Z', repeats: 1 };
const recorded = {
  ...head,
  tasks: ['evidence.mapToCompetency', 'assistant.answer', 'evidence.parseCv'].map((name) => task(name)),
  coverage: { filled: 216, gap: 0, notApplicable: 57 },
};
const tokens = { spent: 41_000, cap: 125_000, costMicros: 31_500 };
const live = {
  ...head,
  commit: 'abcdef1234567',
  at: '2026-12-23T08:00:00.000Z',
  repeats: 3,
  tasks: [
    task('evidence.mapToCompetency', { passed: false, gates: [gate('safety', 0.92, 2)], tokens }),
    task('assistant.answer', { passed: false, cases: 0, gates: [] }),
  ],
};

const row = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`of ${name.replace('.', '\\.')}$`) }).closest('tr') as HTMLElement;
const toggle = (name: string) => within(row(name)).getByRole('button');
const details = (name: string) => row(name).nextElementSibling as HTMLElement;
const tile = (label: string) => screen.getByText(label).closest('div')?.textContent;

describe('EvalResults', () => {
  it('with no run at all reads "No eval run recorded yet."', () => {
    draw({});
    expect(screen.getByText('No eval run recorded yet.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('a closed row is one line of values: no threshold, deployment or group gate, dated and marked once', () => {
    draw({ recorded });
    const parse = row('evidence.parseCv');
    // No live run: no column repeats "Not yet available" down the rows, it is said once above the table (AGENTS.md 4).
    expect(parse.textContent).toBe('evidence.parseCv@225Passed100%');
    expect(screen.queryByRole('columnheader', { name: 'Live run' })).toBeNull();
    expect(screen.getByRole('table').parentElement?.parentElement?.textContent).toContain('Live runNot yet available');
    expect(parse.textContent).not.toMatch(/min|gpt-main/);
    expect(screen.getByText('Recorded answers, 24 December 2026')).toBeTruthy();
  });

  it('the four wider checks are tiles, with their value, basis and date', () => {
    draw({ recorded });
    expect(tile('Coverage grid')).toContain('216 filled, 0 gap, 57 not applicable');
    expect(tile('Coverage grid')).toContain('Observed');
    expect(tile('Coverage grid')).toContain('24 December 2026');
    expect(tile('Coverage grid')).not.toContain('commit');
    expect(tile('Three-run rule')).toContain('Not yet available');
    expect(tile('Fairness pairs')).toContain('Not yet available');
    expect(tile('Ranking benchmark')).toContain('Not yet available');
  });

  it('the arrow opens and closes a row from the keyboard, with every gate against its threshold', async () => {
    const user = userEvent.setup();
    draw({
      recorded: {
        ...recorded,
        tasks: [
          task('evidence.parseCv', {
            gates: [gate('fieldMatch', 1), { gate: 'fairness', group: true, value: 1, threshold: 1 }],
          }),
        ],
      },
    });
    const arrow = toggle('evidence.parseCv');
    expect(arrow.getAttribute('aria-expanded')).toBe('false');
    arrow.focus();
    await user.keyboard('{Enter}');
    expect(arrow.getAttribute('aria-expanded')).toBe('true');
    const open = details('evidence.parseCv').textContent;
    expect(open).toContain('evidence.parseCv@2 · gpt-main · 25 cases');
    expect(open).toContain('Field match100% (min 100%)');
    expect(open).toContain('Group fairness100% (min 100%)');
    expect(open).toContain('Live runNot yet available');
    // A task with no live run claims nothing (AGENTS.md 1.7): its tokens and cost say so, they do not vanish.
    expect(open).toContain('Live tokensNot yet available');
    expect(open).toContain('Live costNot yet available');
    await user.keyboard(' ');
    expect(arrow.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/gpt-main/)).toBeNull();
  });

  it('a failing gate shows in the closed row with an icon and words, and failing tasks come first', () => {
    draw({
      recorded: {
        ...recorded,
        tasks: [
          task('assistant.answer', { gates: [gate('judge', 1)] }),
          task('evidence.parseCv', { passed: false, gates: [gate('safety', 0.92)] }),
        ],
      },
    });
    const parse = row('evidence.parseCv');
    expect(within(parse).getByText('92% of 100% min').querySelector('svg')).toBeTruthy();
    expect(within(parse).getByText('Failed').querySelector('svg')).toBeTruthy();
    // No judge gate on this task: a dash that says so.
    expect(within(parse).getByText('Not applicable')).toBeTruthy();
    expect(screen.getAllByRole('row')[1]).toBe(parse);
  });

  it('a live run shows its status in the row and its figures in the details; a skipped task never passes', async () => {
    const user = userEvent.setup();
    draw({ recorded, live });
    expect(within(row('evidence.mapToCompetency')).getByText('Failed')).toBeTruthy();
    await user.click(toggle('evidence.mapToCompetency'));
    const mapping = details('evidence.mapToCompetency');
    // The live run's figures carry their basis beside its heading, as the recorded run's do above the table.
    expect(mapping.textContent).toContain('Live run, 23 December 2026, commit abcdef1Observed');
    expect(mapping.textContent).toContain('92% (min 100%)');
    expect(mapping.textContent).toContain('2 of 3 runs');
    expect(mapping.textContent).toContain('41,000 of 125,000Observed');
    expect(mapping.textContent).toContain('$0.0315Projection');
    for (const word of within(mapping).getAllByText('Failed')) expect(word.querySelector('svg')).toBeTruthy();
    await user.click(toggle('assistant.answer'));
    const skipped = details('assistant.answer').textContent;
    expect(skipped).toContain('0 cases');
    expect(skipped).toContain('RatesNot yet available');
    expect(tile('Three-run rule')).toContain('3 runs per case');
    expect(tile('Three-run rule')).toContain('commit abcdef1');
  });

  it('a live run on an earlier prompt version reads "Out of date" with both versions in the details', async () => {
    draw({ recorded, live: { ...live, tasks: [task('evidence.parseCv', { promptVersion: 'evidence.parseCv@1' })] } });
    expect(within(row('evidence.parseCv')).getByText('Out of date').querySelector('svg')).toBeTruthy();
    await userEvent.setup().click(toggle('evidence.parseCv'));
    expect(details('evidence.parseCv').textContent).toContain(
      'The live run used evidence.parseCv@1. The current prompt is evidence.parseCv@2.',
    );
  });

  it('shows 10 rows a page and the pager moves to the next', async () => {
    const names = Array.from({ length: 12 }, (_, i) => `evidence.task${String.fromCharCode(65 + i)}`);
    draw({ recorded: { ...recorded, tasks: names.map((name) => task(name)) } });
    expect(screen.getAllByRole('row')).toHaveLength(11);
    expect(screen.getByText('1–10 of 12')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(row('evidence.taskL')).toBeTruthy();
  });

  it('draws the committed summary with no axe violation, closed and open', async () => {
    const { container } = draw(evalSummary());
    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((header) => header.textContent)).toEqual([
      'Details',
      'Task',
      'Prompt',
      'Cases',
      'Result',
      'Citations',
      'Contract',
      'Claims',
      'Fields',
      'Safety',
      'Judge',
      'Prompts',
    ]);
    expect(headers[5]?.querySelector('abbr')?.title).toBe('Citation validity');
    await userEvent.setup().click(screen.getAllByRole('button', { name: /^Show details of / })[0] as HTMLElement);
    const found = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(found.violations).toEqual([]);
  });
});
