// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import BusinessLoading from './BusinessLoading.tsx';
import BusinessError from './error.tsx';

// AIV-P2-222 Scenario: loading and failure.
vi.mock('@/features/status-page/hooks/withReportedError.tsx', () => ({
  withReportedError: (_: string, page: unknown) => page,
}));
afterEach(cleanup);

// The section's layout draws the one H1 above both states (AIV-P1-770).
it('says it is loading, with no second title', async () => {
  render(await BusinessLoading());
  expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  expect(document.querySelector('[aria-busy="true"]')).toBeTruthy();
});

it('says a page could not be loaded, without the error’s own words, and offers another try', async () => {
  const retry = vi.fn();
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <BusinessError error={new Error('AED 90,000 of costs')} retry={retry} />
    </IntlProvider>,
  );
  expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  expect(document.body.textContent).not.toContain('90,000');
  await userEvent.click(screen.getByRole('button', { name: /try again/i }));
  expect(retry).toHaveBeenCalledOnce();
});
