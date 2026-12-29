import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LineChart, type LineChartProps, PeriodBars, type PeriodBarsProps, Waterfall } from './TrendCharts.tsx';

afterEach(cleanup);
const format = (n: number) => `AED ${n}`;
const periods = ['Jan', 'Feb', 'Mar', 'Apr'].map((label) => ({ key: label, label }));
const series: LineChartProps['series'] = [
  { name: 'Sales', tone: 'action', values: [0, 100, null, 200] },
  { name: 'Costs', tone: 'neutral', dashed: true, values: [50, 50, 50, 50] },
];
const line = {
  label: 'Sales and costs',
  periods,
  series,
  format,
  missing: 'Not yet available',
  numbersLabel: 'See the numbers',
};
const noViolations = async (node: Element) =>
  expect((await axe.run(node, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
const all = (c: Element, q: string) => [...c.querySelectorAll<HTMLElement>(q)];
const pct = (value: string | undefined) => Number.parseFloat(value ?? '');

const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>('radio', { name });
const bars = (values: (number | null)[]) => values.map((value, i) => ({ key: `m${i}`, label: `M${i}`, value }));
const bar = (c: Element, key: string) => c.querySelector<HTMLElement>(`[data-bar="${key}"]`);
const step = (key: string, value: number, kind: 'total' | 'change' = 'change') => ({ key, label: key, value, kind });
const box = (c: Element, key: string) => {
  const el = c.querySelector<HTMLElement>(`[data-step="${key}"]`);
  return [pct(el?.style.top), pct(el?.style.height)];
};

/** A page that holds the chosen period, as the console's pages do. */
function usePicked(onPick: (key: string) => void) {
  const [selected, setSelected] = useState('Apr');
  const onSelect = (key: string) => {
    onPick(key);
    setSelected(key);
  };
  return { selected, onSelect };
}
function PickingLine({ onPick }: { onPick: (key: string) => void }) {
  return <LineChart {...line} {...usePicked(onPick)} />;
}
function PickingBars({ onPick, ...props }: PeriodBarsProps & { onPick: (key: string) => void }) {
  return <PeriodBars {...props} {...usePicked(onPick)} />;
}

it("a bar with no value says its own reason, else the chart's (AIV-P5-024)", () => {
  render(
    <PeriodBars
      label="Agreement"
      bars={[
        { key: 'a', label: 'Jan', value: null, missing: 'Too few to show' },
        { key: 'b', label: 'Feb', value: null },
      ]}
      format={format}
      missing="Not yet available"
    />,
  );
  const chart = screen.getByRole('group', { name: 'Agreement' });
  expect(chart.textContent).toContain('Jan: Too few to show');
  expect(chart.textContent).toContain('Feb: Not yet available');
});

describe('LineChart', () => {
  it('draws a gap for null, a dashed series, markers that differ by shape and round axis labels', () => {
    const { container } = render(<LineChart {...line} />);
    const paths = all(container, 'path[data-series]');
    // Two strokes for Sales: Jan-Feb, then Apr alone after the gap.
    expect(paths[0]?.getAttribute('d')?.match(/M/g)).toHaveLength(2);
    expect(paths[1]?.getAttribute('stroke-dasharray')).toBe('6 4');
    expect(all(container, '[data-point="0"]')).toHaveLength(3);
    expect(all(container, '[data-point="0"]')[0]?.className).toContain('rounded-full');
    expect(all(container, '[data-point="1"]')[0]?.className).toContain('rounded-none');
    for (const tick of [0, 50, 100, 150, 200]) expect(screen.getAllByText(format(tick)).length).toBeGreaterThan(0);
    // Zero is at the foot, the highest tick at the head.
    expect(all(container, '[data-point="0"]').map((p) => p.style.top)).toEqual(['100%', '50%', '0%']);
  });

  it('opens the same numbers as a table, with no figure for a gap', async () => {
    const user = userEvent.setup();
    const { container } = render(<LineChart {...line} />);
    const details = container.querySelector('details');
    expect(details?.open).toBe(false);
    await user.click(screen.getByText('See the numbers'));
    expect(details?.open).toBe(true);
    const table = screen.getByRole('table', { name: 'Sales and costs' });
    expect(within(table).getByRole('row', { name: 'Mar Not yet available AED 50' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Costs' })).toBeTruthy();
    await noViolations(container);
  });

  it('selects by click and by arrow keys, and marks the choice by more than colour', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const { container } = render(<PickingLine onPick={onPick} />);
    expect(radio(/^Apr/).checked).toBe(true);
    await user.click(radio(/^Feb: Sales AED 100, Costs AED 50$/));
    expect(onPick).toHaveBeenLastCalledWith('Feb');
    await user.keyboard('{ArrowRight}');
    expect(onPick).toHaveBeenLastCalledWith('Mar');
    expect(radio(/^Mar/).checked).toBe(true);
    const marks = all(container, '[data-selected]');
    expect(marks).toHaveLength(1);
    expect(marks[0]?.className).toContain('border-2');
    expect(screen.getByText('Mar', { selector: 'span.underline' })).toBeTruthy();
    await noViolations(container);
  });

  it('is not selectable without both selected and onSelect', () => {
    render(<LineChart {...line} onSelect={() => {}} />);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('group', { name: 'Sales and costs' })).toBeTruthy();
  });

  it.each([
    ['one period', periods.slice(0, 1), [5]],
    ['all nulls', periods, [null, null, null, null]],
    ['all zeros', periods, [0, 0, 0, 0]],
    ['very large and negative values', periods, [-9e12, 0, 9e12, 1]],
    ['no periods', [], []],
  ])('draws %s with every position inside the plot', (_, p, values) => {
    const { container } = render(<LineChart {...line} periods={p} series={[{ name: 'S', tone: 'action', values }]} />);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    for (const point of all(container, '[data-point]')) {
      expect(pct(point.style.top)).toBeGreaterThanOrEqual(0);
      expect(pct(point.style.top)).toBeLessThanOrEqual(100);
    }
    expect(all(container, '[data-point]')).toHaveLength(values.filter((v) => v !== null).length);
  });

  it('labels every second period of twenty-four, the latest one always', () => {
    const many = Array.from({ length: 24 }, (_, i) => ({ key: `m${i}`, label: `M${i}` }));
    render(<LineChart {...line} periods={many} series={[{ name: 'S', tone: 'action', values: many.map(() => 1) }]} />);
    const axis = screen.queryAllByText(/^M\d+$/, { selector: 'span.wrap-anywhere' });
    expect(axis).toHaveLength(12);
    expect(axis.at(-1)?.textContent).toBe('M23');
  });
});

describe('PeriodBars', () => {
  const props = { label: 'Profit each month', format, missing: 'Not yet available' };

  // SAFETY: mutation check: negative bar top(Math.max(value, 0)) -> top(value) -> this test failed
  it('a positive bar ends on the zero line and a negative one hangs from it', () => {
    const { container } = render(<PeriodBars {...props} bars={bars([300, -100, 0, null])} />);
    const up = bar(container, 'm0');
    const down = bar(container, 'm1');
    // Scale -100..300: zero is 75% from the top.
    expect([up?.style.top, up?.style.height]).toEqual(['0%', '75%']);
    expect([down?.style.top, down?.style.height]).toEqual(['75%', '25%']);
    expect(bar(container, 'm2')?.style.height).toBe('0%');
    expect(bar(container, 'm3')).toBeNull();
    expect(container.querySelector<HTMLElement>('[data-zero]')?.style.top).toBe('calc(var(--spacing) * 40)');
  });

  it('a few bars each print their figure, and a null reads as missing', async () => {
    const { container } = render(<PeriodBars {...props} bars={bars([300, null])} />);
    expect(screen.getByText('M1: Not yet available')).toBeTruthy();
    expect(screen.getByText('Not yet available', { selector: 'span.absolute' })).toBeTruthy();
    expect(screen.getByText('AED 300', { selector: 'span.absolute' })).toBeTruthy();
    await noViolations(container);
  });

  it('twelve bars read the chosen period below, and select by keyboard', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const twelve = bars([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, null, 7]);
    const { container } = render(<PickingBars onPick={onPick} {...props} bars={twelve} />);
    // Nothing matches the chosen key, so the latest period is read.
    expect(container.querySelector('p')?.textContent).toBe('M11: AED 7');
    screen.getByRole<HTMLInputElement>('radio', { name: 'M11: AED 7' }).focus();
    await user.keyboard('{ArrowLeft}');
    expect(onPick).toHaveBeenLastCalledWith('m10');
    expect(container.querySelector('p')?.textContent).toBe('M10: Not yet available');
    expect(all(container, '[data-selected]')).toHaveLength(1);
    await noViolations(container);
  });

  it.each([
    ['one value', [5]],
    ['all nulls', [null, null]],
    ['all zeros', [0, 0]],
    ['very large values', [9e15, -9e15]],
  ])('%s: every length stays inside the plot', (_, values) => {
    const { container } = render(<PeriodBars {...props} bars={bars(values)} />);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    for (const b of all(container, '[data-bar]')) {
      expect(pct(b.style.top)).toBeGreaterThanOrEqual(0);
      expect(pct(b.style.top) + pct(b.style.height)).toBeLessThanOrEqual(100);
    }
  });

  it('with no bars at all says so', () => {
    const { container } = render(<PeriodBars {...props} bars={[]} />);
    expect(container.textContent).toBe('Not yet available');
  });
});

describe('Waterfall', () => {
  // SAFETY: mutation check: a change starts from 0, not the last end -> this test failed
  it('totals stand on the ground and changes float from the last end, through zero', async () => {
    const steps = [
      step('Sales', 100, 'total'),
      step('AI', -40),
      step('Team', -110),
      step('Grant', 30),
      step('Profit', -20, 'total'),
    ];
    const { container } = render(<Waterfall label="Where the money goes" format={format} steps={steps} />);
    // Running: 100, 60, -50, -20. Scale -50..100, so 150 units with zero 100 from the top.
    const close = (key: string, top: number, height: number) => {
      const [t, h] = box(container, key);
      expect(t).toBeCloseTo((top / 150) * 100);
      expect(h).toBeCloseTo((height / 150) * 100);
    };
    close('Sales', 0, 100);
    close('AI', 0, 40);
    close('Team', 40, 110);
    close('Grant', 120, 30);
    close('Profit', 100, 20);
    const direction = (key: string) =>
      container.querySelector(`[data-step="${key}"] ~ span [data-direction]`)?.getAttribute('data-direction');
    expect([direction('AI'), direction('Grant'), direction('Sales')]).toEqual(['down', 'up', undefined]);
    expect(screen.getByRole('list', { name: 'Where the money goes' }).textContent).toContain('+AED 30');
    await noViolations(container);
  });

  it.each([
    ['one step', [step('a', 5, 'total')]],
    ['all zeros', [step('a', 0, 'total'), step('b', 0)]],
    ['very large values', [step('a', 9e15, 'total'), step('b', -2e16)]],
    ['no steps', []],
  ])('%s stays inside the plot', (_, steps) => {
    const { container } = render(<Waterfall label="w" format={format} steps={steps} />);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    for (const el of all(container, '[data-step]')) {
      expect(pct(el.style.top)).toBeGreaterThanOrEqual(0);
      expect(pct(el.style.top) + pct(el.style.height)).toBeLessThanOrEqual(100.001);
    }
  });
});
