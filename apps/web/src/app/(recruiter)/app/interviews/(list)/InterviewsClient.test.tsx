// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InterviewsData } from '@/features/interviews/domain/interviews.ts';
import { InterviewsClient } from './InterviewsClient.tsx';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/interviews',
  useSearchParams: () => new URLSearchParams('show=list'),
}));

afterEach(cleanup);
// jsdom has no matchMedia; the calendar reads it to know a phone.
beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
});

const data: InterviewsData = {
  now: '2026-12-21T08:00:00.000Z',
  ongoing: [],
  completed: [],
  cancelled: [],
  viewerId: 'u1',
  people: 0,
  jobs: 0,
  interviewers: null,
  timeOffers: {},
  reminded: {},
  canInvite: false,
  canCopy: false,
  createsTeams: false,
  workWeek: 'mon_fri',
};

describe('AIV-P1-710 Scenario G: The job was removed or access was revoked', () => {
  it('Interviews says the job is no longer available, only when a scorecard closed to here for that', async () => {
    const intl = await intlConfig('en', 'Asia/Dubai');
    const show = (jobGone: boolean) =>
      render(
        <IntlProvider {...intl}>
          <InterviewsClient {...data} withCalendar jobGone={jobGone} />
        </IntlProvider>,
      );
    show(true);
    // It takes the focus, so it is read out on arrival, and says that what was typed is not kept.
    expect(document.activeElement?.textContent).toBe(
      'That job is no longer available to you. Your last changes to the scorecard were not saved.',
    );
    cleanup();
    show(false);
    expect(screen.queryByText(/no longer available to you/)).toBeNull();
  });
});
