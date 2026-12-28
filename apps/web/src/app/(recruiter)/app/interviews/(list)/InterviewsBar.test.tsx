// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InterviewsData } from '@/features/interviews/domain/interviews.ts';
import { InterviewsClient } from './InterviewsClient.tsx';

// AIV-P1-765: "Schedule" is in the bottom bar of the all-jobs page, not in its header.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/interviews',
  useSearchParams: () => new URLSearchParams(),
}));
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const bar = () => document.querySelector<HTMLElement>('[data-page-bar]');
const data = (interviewers: InterviewsData['interviewers']): InterviewsData => ({
  now: '2026-12-28T06:00:00.000Z',
  viewerId: '0190d4a2-0000-7000-8000-000000000001',
  workWeek: 'mon_fri',
  ongoing: [],
  completed: [],
  cancelled: [],
  interviewers,
  timeOffers: {},
  reminded: {},
  people: 0,
  jobs: 0,
  canInvite: true,
  canCopy: true,
  createsTeams: false,
});

describe('Interviews', () => {
  it('has "Schedule" in the bottom bar, and it opens the same dialog', async () => {
    show(<InterviewsClient {...data([])} withCalendar />);
    expect(screen.getAllByRole('button', { name: 'Schedule' })).toHaveLength(1);
    await userEvent.click(within(bar() as HTMLElement).getByRole('button', { name: 'Schedule' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('has no bar for someone who may not schedule, and none on a job’s tab', () => {
    show(<InterviewsClient {...data(null)} withCalendar />);
    expect(bar()).toBeNull();
    cleanup();
    show(<InterviewsClient {...data([])} />);
    expect(bar()).toBeNull();
  });
});
