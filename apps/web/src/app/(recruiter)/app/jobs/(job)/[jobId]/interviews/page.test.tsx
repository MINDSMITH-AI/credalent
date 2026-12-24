// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
  it('says so and links to the ranking', async () => {
    render(await JobInterviewsPage({ params: Promise.resolve({ jobId: 'j1' }) } as never));
    expect(screen.getByText('No candidate is invited to interview yet.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to ranking' }).getAttribute('href')).toBe('/app/jobs/j1/candidates');
  });
});
