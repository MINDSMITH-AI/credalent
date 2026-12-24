import { describe, expect, it, vi } from 'vitest';
import ApplyPage from './page.tsx';

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@/server/flags', () => ({ candidateSite: () => undefined }));
vi.mock('@/server/apply', () => ({ getApplyReads: () => ({ findApplyTarget: async () => null }) }));
vi.mock('@/server/candidateAccounts', () => ({ getCandidateAccounts: vi.fn(), identityEmail: vi.fn() }));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: vi.fn() }));
vi.mock('./ApplyView.tsx', () => ({ ApplyView: () => null }));

// A job taken down, or a slug no job had, answers not found before any sign-in is asked for.
describe('the apply page', () => {
  it.each(['no-longer-open-000000000000', 'Not A Slug'])('is not found for %s', async (slug) => {
    const page = ApplyPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) } as never);
    await expect(page).rejects.toThrow('notFound');
  });
});
