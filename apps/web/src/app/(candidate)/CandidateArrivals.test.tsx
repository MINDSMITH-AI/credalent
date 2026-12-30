// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NEEDS_YOU_POLL_MS } from '@/features/candidate-notifications/hooks/useNeedsYouArrivals.ts';
import { CandidateArrivals } from './CandidateArrivals.tsx';
import { CandidateSite } from './CandidateSite.tsx';
import { clientMessages } from './clientMessages.ts';

// AIV-P2-247: the signed-in candidate's toast over a stood-in count route, with the words the site hands the browser.
vi.mock('next/navigation', () => ({ usePathname: () => '/jobs', useRouter: () => ({ refresh: () => {} }) }));
const count = vi.fn(async () => Response.json({ waiting: 3 }));
const minute = () => act(() => vi.advanceTimersByTimeAsync(NEEDS_YOU_POLL_MS));
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', count);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  count.mockClear();
});
const words = async () => {
  const intl = await intlConfig('en', 'Asia/Dubai');
  return { ...intl, messages: clientMessages(intl.messages) };
};

it('tells a signed-in candidate what arrived, with a link to their notifications', async () => {
  render(
    <IntlProvider {...await words()}>
      <CandidateArrivals drawn={2} />
    </IntlProvider>,
  );
  expect(screen.queryAllByText('New notification')).toHaveLength(0);
  await minute();
  expect(count).toHaveBeenCalledWith('/candidates/bell', { cache: 'no-store' });
  expect(screen.queryAllByText('New notification').length).toBeGreaterThan(0);
  expect(screen.getByRole('link', { name: 'View' }).getAttribute('href')).toBe('/candidates/me/notifications');
});

// SAFETY: mutation check: `signedIn &&` removed before <CandidateArrivals> in CandidateSite.tsx -> this test failed
it('reads nothing for a visitor who is not signed in', async () => {
  render(
    <CandidateSite
      intl={await words()}
      signedIn={false}
      signOutAction={async () => {}}
      copyright=""
      themeControl={null}
    >
      <p>Page</p>
    </CandidateSite>,
  );
  await minute();
  expect(count).not.toHaveBeenCalled();
});
