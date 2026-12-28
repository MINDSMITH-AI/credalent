// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import InvoicesError from './error.tsx';

afterEach(cleanup);

it('invoices that do not load say so with "Try again", and show no total and no error text (AIV-P5-048)', async () => {
  const retry = vi.fn();
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <InvoicesError error={new Error('select from billing.invoice failed')} retry={retry} />
    </IntlProvider>,
  );
  expect(screen.getByText('Something went wrong on our side')).toBeTruthy();
  expect(screen.queryByText(/AED|select from/)).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
});
