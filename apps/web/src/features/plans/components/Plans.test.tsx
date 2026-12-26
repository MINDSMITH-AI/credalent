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
const start = () => screen.queryByRole('link', { name: /^Start Plus, AED\s49 a month$/ });

describe('the Plans page (AIV-P4-003)', () => {
  it('states the rule that holds on both plans', () => {
    show('visitor');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Free to apply. Plus if you want help showing your work.',
    );
    expect(document.body.textContent).toContain(
      'One rule holds on both plans: paying never changes how recruiters rank you. Plus helps you present what is true; it cannot add what is not.',
    );
  });

  it.each([
    ['Browse and apply', 'Included', 'Included'],
    ['CV check', '1 job at a time', 'Unlimited, any job'],
    ['Portfolio page at your own address', 'Not included', 'Included'],
    ['CV tailored to each job', 'Not included', 'Included'],
    ['Gap report before you apply', 'Not included', 'Included'],
    ['Interview preparation', 'Not included', 'Included'],
    ['Job alerts ranked by fit', 'Not included', 'Included'],
  ])('the row %s compares Free and Plus, in words', (row, free, plus) => {
    show('visitor');
    expect(cells(row)).toEqual([free, plus]);
  });

  it('has one row for every Plus feature billing unlocks, and prices Plus from billing', () => {
    expect(PLAN_ROWS.map(({ key }) => key)).toEqual(expect.arrayContaining([...PLUS_FEATURES]));
    show('visitor');
    expect(screen.getByRole('columnheader', { name: /AED\s49 a month, cancel any time/ })).toBeTruthy();
  });

  it('a visitor goes to sign-up, which returns to payment', () => {
    show('visitor');
    expect(start()?.getAttribute('href')).toBe('/candidates/signup?next=%2Fcandidates%2Fplus%2Fcheckout');
    expect(screen.getByRole('link', { name: 'Stay on Free' }).getAttribute('href')).toBe('/jobs');
    expect(screen.queryByText('Your plan')).toBeNull();
  });

  it('a Free candidate goes to the payment page', () => {
    show('free');
    expect(start()?.getAttribute('href')).toBe('/candidates/plus/checkout');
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
    // Contrast needs real styles: the dark-sweep e2e spec and the journey's axe pass cover it.
    const results = await axe.run(baseElement, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations).toEqual([]);
  });
});
