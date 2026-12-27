// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { pilotView } from '../domain/pilot.ts';
import { aCompany, emptyBook } from '../testBook.ts';
import { DecisionDayForm } from './DecisionDayForm.tsx';
import { Pilot } from './Pilot.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const draw = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

describe('Pilot, today', () => {
  it('Scenario: shows use from records, with no price, and passes axe', async () => {
    const book = emptyBook({
      decisionOn: '2027-01-15',
      companies: [aCompany('1', { name: 'Demo Hiring Co' })],
    });
    const { container } = draw(<Pilot view={pilotView(book)} />);
    expect(screen.getByText('20 days until you decide.')).toBeTruthy();
    expect(screen.getByText('On 15 January 2027 you choose: start to charge, or run the pilot longer.')).toBeTruthy();
    expect(screen.getAllByText('Demo Hiring Co').length).toBeGreaterThan(0);
    expect(screen.getByText(/Opened the workspace this week: Not yet available/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/AED|price/i);
    const found = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(found.violations).toEqual([]);
  });

  it('reads "Not yet available" with no decision date and an empty book, and draws no form for others', () => {
    draw(<Pilot view={pilotView(emptyBook())} />);
    expect(screen.getByText('Days until you decide: Not yet available')).toBeTruthy();
    expect(screen.getByText('No company is in the pilot yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /decision day/i })).toBeNull();
  });

  it('pages 40 companies, keeping "Real numbers only" in the links', () => {
    const companies = Array.from({ length: 40 }, (_, i) => aCompany(`c${i}`));
    draw(<Pilot view={pilotView(emptyBook({ companies }))} real />);
    expect(screen.getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe(
      '/ops/business/pilot?page=2&real=1',
    );
  });

  it('Scenario: An Owner sets the decision date: the preview shows old and new, and only Confirm sends', async () => {
    const onConfirm = vi.fn(async () => {});
    draw(
      <DecisionDayForm
        current={null}
        open
        onOpenChange={() => {}}
        day="2027-01-15"
        onDayChange={() => {}}
        reason="Board meets in January"
        onReasonChange={() => {}}
        canConfirm
        onConfirm={onConfirm}
        done={false}
      />,
    );
    expect(screen.getByText('Now: not set')).toBeTruthy();
    expect(screen.getByText('New: 15 January 2027')).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
