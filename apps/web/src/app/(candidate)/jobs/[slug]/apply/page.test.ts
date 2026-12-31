import { describe, expect, it, vi } from 'vitest';
import ApplyPage from './page.tsx';

const findApplyTarget = vi.hoisted(() => vi.fn(async (_slug: string): Promise<{ title: string } | null> => null));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@/server/flags', () => ({ candidateSite: () => undefined }));
vi.mock('@/server/apply', () => ({ getApplyReads: () => ({ findApplyTarget }) }));
vi.mock('@/server/candidateAccounts', () => ({ getCandidateAccounts: vi.fn(), identityEmail: vi.fn() }));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: vi.fn() }));
vi.mock('./ApplyView.tsx', () => ({ ApplyView: () => null }));

// A job taken down, or a slug no job had, answers not found before any sign-in is asked for.
describe('the apply page', () => {
  it.each(['no-longer-open-000000000000', 'Not A Slug'])('is not found for %s', async (slug) => {
    const page = ApplyPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) } as never);
    await expect(page).rejects.toThrow('notFound');
  });

  // AIV-P1-788 (F49): an account first, with sign-in beside it, and back to this job's application.
  it.each([
    ['', '/jobs/qa-lead-000000000001/apply'],
    ['linkedin', '/jobs/qa-lead-000000000001/apply?source=linkedin'],
    ['https://elsewhere.example', '/jobs/qa-lead-000000000001/apply'],
  ])('signed out with source "%s" goes to sign-up, which returns here', async (source, back) => {
    findApplyTarget.mockResolvedValueOnce({ title: 'QA Lead' });
    const page = ApplyPage({
      params: Promise.resolve({ slug: 'qa-lead-000000000001' }),
      searchParams: Promise.resolve({ source }),
    } as never);
    await expect(page).rejects.toThrow(`redirect /candidates/signup?next=${encodeURIComponent(back)}`);
  });
});
