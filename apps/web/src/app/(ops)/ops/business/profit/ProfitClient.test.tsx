// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { tap } from '@credalent/ui/testing';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShownMonth } from '@/features/ops-business/domain/book.ts';
import { book, company, december } from '@/features/ops-business/domain/book.fixture.ts';
import { draftOf } from '@/features/ops-business/domain/monthForm.ts';
import { profitView } from '@/features/ops-business/domain/profit.ts';
import { ProfitClient } from './ProfitClient.tsx';

// AIV-P2-223: the Profit and cash page and its month form.
const save = vi.hoisted(() => vi.fn());
vi.mock('@/features/ops-business/services/month.ts', () => ({ saveMonthFigures: save }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => save.mockReset().mockResolvedValue({}));
afterEach(cleanup);

const sold = company('Gulf Talent Partners', [['2026-11-01', 17_740_000]]);

const draw = (months: ShownMonth[] = [december]) =>
  render(
    <IntlProvider {...intl}>
      <ProfitClient view={profitView(book({ companies: [sold], months }))} months={months} today="2026-12-26" />
    </IntlProvider>,
  );
const violations = async () =>
  (await axe.run(document.body, { rules: { region: { enabled: false } } })).violations.map((v) => v.id);
const text = () => document.body.textContent.replace(/\s/g, ' ');

describe('Profit', () => {
  it('shows profit, what is left, the bank and how long it lasts, and passes axe', async () => {
    draw();
    expect(text()).toContain('Profit in Dec 2026');
    expect(text()).toContain('AED 7,400');
    expect(text()).toContain('76%');
    expect(text()).toContain('15 months');
    expect(text()).toContain('even if half the sales stop');
    const table = screen.getByRole('table', { name: 'All costs' });
    expect(within(table).getByText('Of AED 100 sold')).toBeTruthy();
    expect(within(table).getByText('96')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Enter a month’s figures' })).toHaveLength(1);
    expect(await violations()).toEqual([]);
  });

  it('reads "Not yet available", never 0, without costs', () => {
    draw([]);
    expect(screen.getAllByText('Not yet available').length).toBeGreaterThanOrEqual(8);
    expect(screen.queryByRole('table')).toBeNull();
    expect(text()).not.toMatch(/AED 0|\b0%|0 months/);
  });

  it('opens filled with the stored month, previews, and saves only on confirm', async () => {
    const user = userEvent.setup();
    draw();
    await user.click(screen.getByRole('button', { name: 'Enter a month’s figures' }));
    const bank = screen.getByLabelText<HTMLInputElement>('Bank balance');
    expect(bank.value).toBe('1240000');
    expect(screen.getByLabelText<HTMLInputElement>('LinkedIn').value).toBe('4500.50');
    expect(await violations()).toEqual([]);

    await user.clear(bank);
    await user.type(bank, '1,234.56');
    await user.type(screen.getByLabelText('Reason for this change'), 'December closing figures');
    await user.click(screen.getByRole('button', { name: 'Review changes' }));
    const changes = screen.getByRole('table', { name: 'What will change' });
    expect(within(changes).getAllByRole('row')).toHaveLength(2);
    expect(changes.textContent.replace(/\s/g, ' ')).toContain('AED 1,234.56');
    expect(save).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    const stored = draftOf('2026-12', december);
    expect(save).toHaveBeenCalledWith({
      ...stored,
      values: { ...stored.values, bank: '1,234.56' },
      reason: 'December closing figures',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  // AIV-P1-767: "Save" takes the place of "Review changes", and the review needs no server.
  // SAFETY: mutation check: `onePress` taken off "Save" -> both cases failed
  it.each([
    [
      'double click',
      (review: HTMLElement, confirm: () => HTMLElement) => {
        fireEvent.click(review, { detail: 1 });
        fireEvent.click(confirm(), { detail: 2 });
      },
    ],
    [
      'double tap',
      async (review: HTMLElement, confirm: () => HTMLElement) => {
        await tap(review);
        await tap(confirm());
      },
    ],
  ])('a %s on "Review changes" saves nothing', async (_, gesture) => {
    const user = userEvent.setup();
    draw();
    await user.click(screen.getByRole('button', { name: 'Enter a month’s figures' }));
    await user.type(screen.getByLabelText('Bank balance'), '5');
    await user.type(screen.getByLabelText('Reason for this change'), 'December closing figures');
    await gesture(screen.getByRole('button', { name: 'Review changes' }), () =>
      screen.getByRole('button', { name: 'Save' }),
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('marks a wrong amount beside its field, focuses it and does not preview', async () => {
    const user = userEvent.setup();
    draw();
    await user.click(screen.getByRole('button', { name: 'Enter a month’s figures' }));
    const bank = screen.getByLabelText('Bank balance');
    await user.clear(bank);
    await user.type(bank, '1.234{Enter}');
    expect(bank.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(bank);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('shows the server’s refusal beside the month and keeps the typed figures', async () => {
    save.mockResolvedValue({ errors: { month: 'month_ahead' } });
    const user = userEvent.setup();
    draw();
    await user.click(screen.getByRole('button', { name: 'Enter a month’s figures' }));
    const bank = screen.getByLabelText<HTMLInputElement>('Bank balance');
    await user.type(bank, '5');
    await user.type(screen.getByLabelText('Reason for this change'), 'December closing figures');
    await user.click(screen.getByRole('button', { name: 'Review changes' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/once the month has begun/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Bank balance').value).toBe('12400005');
  });

  it('says that saving an example month makes it real, even with nothing changed', async () => {
    const user = userEvent.setup();
    draw([{ ...december, example: true }]);
    await user.click(screen.getByRole('button', { name: 'Enter a month’s figures' }));
    expect(screen.getByText(/Saving turns it into a real month/)).toBeTruthy();
    await user.type(screen.getByLabelText('Reason for this change'), 'These are the real figures');
    await user.click(screen.getByRole('button', { name: 'Review changes' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(false);
  });
});
