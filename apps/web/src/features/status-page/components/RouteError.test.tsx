// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RouteError } from './RouteError.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

describe('RouteError (AIV-P1-694)', () => {
  it('keeps the page header, says nothing saved is lost and retries', async () => {
    const retry = vi.fn();
    render(
      <IntlProvider {...intl}>
        <RouteError title="Inbox" retry={retry} />
      </IntlProvider>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Inbox' })).toBeTruthy();
    expect(screen.getByText('Nothing you saved is lost.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('is a step heading under a job title', () => {
    render(
      <IntlProvider {...intl}>
        <RouteError title="Ranking" retry={() => {}} step />
      </IntlProvider>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Ranking' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });
});
