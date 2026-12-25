// @vitest-environment jsdom
import { evalSummary, type EvalGate, type EvalSummary, type EvalTask } from '@credalent/ai/eval-summary';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { evalView } from '../domain/evalResults.ts';
import { EvalResults } from './EvalResults.tsx';

// AIV-P1-741: "AI eval set" in its states. The live figures are synthetic: no live run is committed.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const draw = (summary: EvalSummary) =>
  render(
    <IntlProvider {...intl}>
      <EvalResults view={evalView(summary)} />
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

const row = (name: string) => screen.getByRole('row', { name: new RegExp(name.replace('.', '\\.')) });
const cells = (name: string) => within(row(name)).getAllByRole('cell');
const line = (label: string) => screen.getByText(label).closest('div')?.textContent;

describe('EvalResults', () => {
  it('with no run at all reads "No eval run recorded yet."', () => {
    draw({});
    expect(screen.getByText('No eval run recorded yet.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('recorded only: every live figure reads "Not yet available" and the recorded ones are dated', () => {
    draw({ recorded });
    expect(screen.getByRole('columnheader', { name: /Recorded answers, 24 December 2026/ })).toBeTruthy();
    const parse = row('evidence.parseCv');
    expect(parse.textContent).toContain('evidence.parseCv@2 · gpt-main · 25 cases');
    expect(parse.textContent).toContain('100% (min 100%)');
    // Live run, live tokens and live cost.
    expect(within(parse).getAllByText('Not yet available')).toHaveLength(3);
    expect(line('Coverage grid')).toContain('216 filled, 0 gap, 57 not applicable');
    expect(line('Coverage grid')).toContain('24 December 2026');
    expect(line('Coverage grid')).not.toContain('commit');
    expect(line('Three-run rule')).toContain('Not yet available');
    expect(line('Fairness pairs')).toContain('Not yet available');
    expect(line('Ranking benchmark')).toContain('Not yet available');
  });

  it('a failing gate and a skipped task read "Failed" with an icon, never passing', () => {
    draw({ recorded, live });
    const mapping = cells('evidence.mapToCompetency')[2] as HTMLElement;
    expect(mapping.textContent).toContain('92% (min 100%)');
    expect(mapping.textContent).toContain('2 of 3 runs');
    // The task's verdict and the failing gate, each a word beside a drawn icon.
    for (const word of within(mapping).getAllByText('Failed')) expect(word.querySelector('svg')).toBeTruthy();
    expect(within(mapping).getAllByText('Failed')).toHaveLength(2);
    expect(row('evidence.mapToCompetency').textContent).toContain('41,000 of 125,000');
    expect(row('evidence.mapToCompetency').textContent).toContain('$0.0315');
    expect(screen.getByRole('columnheader', { name: /Live cost/ }).textContent).toContain('Projection');
    const skipped = cells('assistant.answer')[2] as HTMLElement;
    expect(within(skipped).getByText('Failed')).toBeTruthy();
    expect(within(skipped).getByText('Not yet available')).toBeTruthy();
    expect(skipped.textContent).not.toContain('%');
    expect(line('Three-run rule')).toContain('3 runs per case');
    expect(line('Three-run rule')).toContain('commit abcdef1');
  });

  it('a live run on an earlier prompt version reads "Out of date" with both versions, under its own date', () => {
    draw({ recorded, live: { ...live, tasks: [task('evidence.parseCv', { promptVersion: 'evidence.parseCv@1' })] } });
    const cell = cells('evidence.parseCv')[2] as HTMLElement;
    expect(within(cell).getByText('Out of date').querySelector('svg')).toBeTruthy();
    expect(cell.textContent).toContain(
      'The live run used evidence.parseCv@1. The current prompt is evidence.parseCv@2.',
    );
    expect(screen.getByRole('columnheader', { name: /Live run, 23 December 2026/ })).toBeTruthy();
  });

  it('draws the committed summary with no control to reach and no axe violation', async () => {
    const summary = evalSummary();
    const { container } = draw(summary);
    expect(screen.getAllByRole('row')).toHaveLength((summary.recorded?.tasks.length ?? 0) + 1);
    // Nothing here is interactive: the table's own scroll box is the only keyboard stop, when it scrolls.
    expect(container.querySelectorAll('a, button, input, select, summary')).toHaveLength(0);
    const found = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(found.violations).toEqual([]);
  });
});
