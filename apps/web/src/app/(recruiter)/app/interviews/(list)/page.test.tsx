import type { ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import InterviewsPage from './page.tsx';

vi.mock('@/features/interviews/services/loadInterviews.ts', () => ({ loadInterviews: async () => ({}) }));
vi.mock('@/features/shell/services/request.ts', () => ({ requireScreen: async () => {} }));
vi.mock('@/server/features', () => ({ featureState: async () => ({ lock: null }) }));
vi.mock('@/server/workspace', () => ({ inActiveWorkspace: async () => ({ value: { lock: null } }) }));
vi.mock('../../Placeholder.tsx', () => ({ screenMetadata: () => () => ({}) }));
vi.mock('./InterviewsClient.tsx', () => ({ InterviewsClient: () => null }));

// AIV-P1-710 scenario G: `?gone=job` is what a scorecard whose job was lost closes to; any other value says nothing.
it.each([
  ['job', true],
  ['Senior AI Engineer', false],
  [undefined, false],
])('?gone=%s: the note shows is %s', async (gone, shown) => {
  const page = (await InterviewsPage({ searchParams: Promise.resolve({ gone }) } as never)) as ReactElement<{
    jobGone: boolean;
  }>;
  expect(page.props.jobGone).toBe(shown);
});
