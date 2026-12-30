// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import TransactionsError from '../transactions/error.tsx';
import InvoicesError from './error.tsx';

afterEach(cleanup);

it.each([
  ['invoices', InvoicesError],
  ['transactions', TransactionsError],
])('%s that do not load say so with "Try again", and show no total and no error text', async (_name, Failed) => {
  const retry = vi.fn();
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <Failed error={new Error('select from billing.invoice failed')} retry={retry} />
    </IntlProvider>,
  );
  expect(screen.getByText('Something went wrong on our side')).toBeTruthy();
  expect(screen.queryByText(/AED|select from/)).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
});
