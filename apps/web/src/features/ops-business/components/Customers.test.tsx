// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Book } from '../domain/book.ts';
import { book, company, member } from '../domain/book.fixture.ts';
import { customersView } from '../domain/customers.ts';
import { Customers } from './Customers.tsx';

// AIV-P2-223: the Customers page.
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const draw = (from: Book) =>
  render(
    <IntlProvider {...intl}>
      <Customers view={customersView(from)} />
    </IntlProvider>,
  );
const violations = async () =>
  (await axe.run(document.body, { rules: { region: { enabled: false } } })).violations.map((v) => v.id);

const full = book({
  companies: Array.from({ length: 12 }, (_, i) =>
    company(`Sample Co ${String(i + 1).padStart(2, '0')}`, [['2026-10-01', 145_000]], {
      activeDays: i === 0 ? 0 : 5,
    }),
  ),
  plus: [member('p1', '2026-10-02'), member('p2', '2026-10-02', { endedOn: '2026-11-10', leaveReason: 'found_job' })],
});

describe('Customers', () => {
  it('shows who pays, who stays, why they leave and each company, and passes axe', async () => {
    const user = userEvent.setup();
    draw(full);
    expect(screen.getByText('13')).toBeTruthy();
    expect(screen.getByText(/100% leave because they found a job/)).toBeTruthy();
    expect(screen.getByText(/companies that joined in Oct 2026, 100% were still paying after 2 months/)).toBeTruthy();

    const doing = screen.getByRole('table', { name: 'How each company is doing' });
    expect(within(doing).getAllByRole('row')).toHaveLength(11);
    expect(within(doing).getByText('May leave')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(within(doing).getAllByRole('row')).toHaveLength(3);

    await user.click(screen.getByRole('radio', { name: 'Plus members' }));
    const plus = screen.getByRole('table', { name: 'Plus members still paying, by the month they started' });
    // Start and two months on; the months still to come are empty, not 0.
    expect([...plus.querySelectorAll('tbody td')].map((td) => td.textContent)).toEqual([
      expect.stringContaining('Oct 2026'),
      '100%',
      '50%',
      '50%',
      '',
      '',
      '',
    ]);
    expect(await violations()).toEqual([]);
  });

  it('reads "Not yet available", never 0, with no records', async () => {
    draw(book());
    expect(screen.getAllByText('Not yet available').length).toBeGreaterThanOrEqual(7);
    expect(screen.queryByText('0')).toBeNull();
    expect(await violations()).toEqual([]);
  });

  it('says once that active days are unknown, with no column of blanks', () => {
    draw(book({ companies: [company('Sample Co', [['2026-12-01', 1]], { activeDays: null })] }));
    expect(screen.getByText('Active days and a status are not yet available.')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'We think' })).toBeNull();
  });
});
