import { describe, expect, it, vi } from 'vitest';
import MyApplicationsPage from './page.tsx';

// AIV-P3-012: no path under /candidates/me opens anything, another candidate's application id among them.
vi.mock('@/server/flags', () => ({ candidateSite: () => undefined }));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => 'candidate-user' }));
vi.mock('@/server/candidateAccounts', () => ({ getCandidateAccounts: vi.fn(), identityEmail: vi.fn() }));
vi.mock('@/server/candidateApplications', () => ({ getMyApplications: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
}));
vi.mock('./MyApplicationsView.tsx', () => ({ MyApplicationsView: () => null }));

describe('My applications (server)', () => {
  it('an application id under it is a 404, read by nobody', async () => {
    const params = Promise.resolve({ section: ['0190d4a2-0000-7000-8000-00000000d001'] });
    await expect(MyApplicationsPage({ params, searchParams: Promise.resolve({}) })).rejects.toThrow('404');
  });
});
