// @vitest-environment jsdom
import { PLUS_FEATURES, PLUS_PRICE } from '@credalent/billing';
import { formatMoney, intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PLAN_ROWS, type PlanState } from '../domain/plans.ts';
import { Plans } from './Plans.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (state: PlanState) =>
  render(
    <IntlProvider {...intl}>
      <main>
        <Plans state={state} freePrice="AED 0" plusPrice={formatMoney(PLUS_PRICE, 'en')} />
      </main>
    </IntlProvider>,
  );
// A tick is read as "Included"; the cell's text is what a screen reader gets.
const cells = (name: string) =>
  within(screen.getByRole('row', { name: new RegExp(`^${name}`) }))
    .getAllByRole('cell')
    .map((c) => c.textContent);
const start = () => screen.queryByRole('link', { name: /Start Plus/ });

describe('the Plans page (AIV-P4-003)', () => {
  it('states the rule that holds on both plans', () => {
    show('visitor');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Free to apply. Plus if you want help showing your work.',
    );
    expect(document.body.textContent).toContain(
      'One rule holds on both plans: paying never changes how recruiters rank you. Plus helps you present what is true. It cannot add what is not.',
    );
  });

  it.each([
    ['Browse and apply', 'Included', 'Included'],
    ['CV check', '1 job at a time', 'Still being built'],
    ['Portfolio page at your own address', 'Not included', 'Still being built'],
    ['CV tailored to each job', 'Not included', 'Still being built'],
    ['Gap report before you apply', 'Not included', 'Still being built'],
    ['Add evidence once, reuse it', 'Not included', 'Still being built'],
    ['Interview preparation', 'Not included', 'Still being built'],
    ['Job alerts ranked by fit', 'Not included', 'Still being built'],
    ['Feedback if you are not taken forward', 'Not included', 'Still being built'],
  ])('the row %s compares Free and Plus, in words', (row, free, plus) => {
    show('visitor');
    expect(cells(row)).toEqual([free, plus]);
  });

  it('shows no placeholder address', () => {
    show('visitor');
    expect(document.body.textContent).not.toContain('.example');
  });

  it('has one row for every Plus feature billing unlocks, and prices Plus from billing', () => {
    expect(PLAN_ROWS.map(({ key }) => key)).toEqual(expect.arrayContaining([...PLUS_FEATURES]));
    show('visitor');
    expect(screen.getByRole('columnheader', { name: /AED\s49 a month, cancel any time/ })).toBeTruthy();
  });

  it.each(['visitor', 'free'] as const)('sells nothing to a %s while the tools are being built', (state) => {
    show(state);
    expect(start()).toBeNull();
    expect(document.body.textContent).toContain('are still being built. You never need it to apply.');
    expect(screen.getByRole('link', { name: 'Stay on Free' }).getAttribute('href')).toBe('/jobs');
    expect(screen.queryByText('Your plan')).toBeNull();
  });

  it('a Plus member sees "Your plan" in the Plus column and no purchase button', () => {
    show('plus');
    expect(screen.getByRole('columnheader', { name: /^Plus/ }).textContent).toContain('Your plan');
    expect(start()).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it.each(['visitor', 'free', 'plus'] as const)('has no axe violations for a %s', async (state) => {
    const { baseElement } = show(state);
    // Contrast needs real styles: the dark-sweep e2e spec covers it in dark.
    const results = await axe.run(baseElement, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations).toEqual([]);
  });
});
