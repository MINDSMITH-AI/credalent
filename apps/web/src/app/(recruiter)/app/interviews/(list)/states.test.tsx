// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import InterviewsError from './error.tsx';
import InterviewsLoading from './loading.tsx';

// AIV-P1-305: the calendar and the list are one route, so its loading and error files answer for ?view=calendar too.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
  window.history.replaceState(null, '', '/app/interviews?view=calendar');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

describe('Scenario Outline: Empty, loading and error', () => {
  it('the interviews cannot be read: "We could not load the interviews. Try again."', async () => {
    const retry = vi.fn();
    show(<InterviewsError error={new Error('x')} retry={retry} />);
    expect(screen.getByRole('alert').textContent).toBe('We could not load the interviews. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('the interviews are still loading: "Loading interviews…"', async () => {
    show(await InterviewsLoading());
    expect(screen.getByRole('status').textContent).toBe('Loading interviews…');
  });
});
