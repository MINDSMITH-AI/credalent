// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import JoinInterviewRoute from './page.tsx';

vi.mock('@/features/interview-join/services/loadJoin.ts', () => ({
  loadJoin: async () => ({ status: 'open', page: { timeZone: 'Europe/London' } }),
}));
// The page's own content has its tests; this one reads only the zone the route hands down to it.
vi.mock('./JoinInterview.tsx', async () => {
  const { useTimeZone } = await import('@credalent/i18n/react');
  return { JoinInterview: () => <p>{useTimeZone()}</p> };
});

// AIV-P1-449: the layout sets the default zone; the route overrides it with the link's workspace's.
// SAFETY: mutation check: removed ZoneIntl from page.tsx -> this test failed ("Asia/Dubai")
it('shows the page in the zone of the link’s workspace', async () => {
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      {await JoinInterviewRoute({ params: Promise.resolve({ token: 't' }), searchParams: Promise.resolve({}) })}
    </IntlProvider>,
  );
  expect(screen.getByText('Europe/London')).toBeTruthy();
});
