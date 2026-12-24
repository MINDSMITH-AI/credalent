import { describe, expect, it, vi } from 'vitest';
import JobLayout from './layout.tsx';

// AIV-P1-012: a job the member is not granted renders none of its pages.
vi.mock('./loadJob.ts', () => ({ loadJob: async () => ({ missing: 'forbidden' }) }));
vi.mock('./JobHeaderNav.tsx', () => ({ JobHeaderNav: () => null }));
vi.mock('@/server/env', () => ({ env: () => ({}) }));
vi.mock('@/server/flags', () => ({ pilotMode: () => false }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
}));

describe('the job layout (server)', () => {
  // SAFETY: mutation check: the job layout returned its children instead of forbidden() for a job not granted -> this test failed
  it('a job not granted is a 403, before any page under it', async () => {
    await expect(JobLayout({ children: 'page', params: Promise.resolve({ jobId: 'j1' }) })).rejects.toThrow('403');
  });
});
