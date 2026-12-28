// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { buttonClassName } from '@credalent/ui';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JobInterviewsError from './error.tsx';
import JobInterviewsLoading from './loading.tsx';
import JobInterviewsPage from './page.tsx';

// AIV-P1-165 §12: a job with no interviews says how to choose candidates and offers the ranking.
vi.mock('@/features/interviews/services/loadInterviews.ts', () => ({ loadInterviews: async () => ({}) }));
vi.mock('@/features/round-plan/services/loadRoundPlan.ts', () => ({ loadRoundPlan: async () => ({}) }));
vi.mock('../../../../interviews/(list)/InterviewsClient.tsx', () => ({
  InterviewsClient: ({ empty }: { empty: ReactNode }) => empty,
}));
vi.mock('../../../../settings/rounds/RoundPlanClient.tsx', () => ({ JobRoundPlanClient: () => null }));
vi.mock('../metadata.ts', () => ({ jobPageMetadata: () => () => ({}) }));

afterEach(cleanup);

describe("a job's Interviews tab with nobody invited", () => {
  it("says how to start and offers the ranking as the primary button, with a link to the job's calendar", async () => {
    render(await JobInterviewsPage({ params: Promise.resolve({ jobId: 'j1' }) } as never));
    expect(screen.getByText('Choose candidates on Ranking to start Round 1.')).toBeTruthy();
    const ranking = screen.getByRole('link', { name: 'Go to ranking' });
    expect(ranking.getAttribute('href')).toBe('/app/jobs/j1/candidates');
    expect(ranking.className).toBe(buttonClassName('primary'));
    expect(screen.getByRole('link', { name: 'Open the calendar for this job' }).getAttribute('href')).toBe(
      '/app/interviews?show=week&job=j1',
    );
  });
});

describe("a job's Interviews tab while loading and on error (AIV-P1-712)", () => {
  it('says so in the tab, and "Try again" reads it again', async () => {
    const intl = await intlConfig('en', 'Asia/Dubai');
    const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
    show(<JobInterviewsLoading />);
    expect(screen.getByRole('status').textContent).toBe('Loading interviews…');
    cleanup();
    const retry = vi.fn();
    show(<JobInterviewsError error={new Error('x')} retry={retry} />);
    expect(screen.getByRole('alert').textContent).toBe('We could not load the interviews. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
