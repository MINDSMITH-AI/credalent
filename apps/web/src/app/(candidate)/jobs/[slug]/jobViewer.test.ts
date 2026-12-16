import { it, expect, vi, beforeEach } from 'vitest';
import { jobViewer } from './jobViewer.ts';

const session = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
const read = vi.hoisted(() => vi.fn());
const account = vi.hoisted(() =>
  vi.fn(async (id: string, work: (context: { id: string }) => Promise<string | null>) => work({ id })),
);
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: session }));
vi.mock('@/server/candidateAccounts', () => ({
  getCandidateAccounts: () => ({ withAccount: account, getMyAccount: read }),
}));
beforeEach(() => vi.clearAllMocks());

// SAFETY: mutation check: removed the preparation guard -> skips account reads failed.
it('skips account reads for guests and jobs without preparation', async () => {
  session.mockResolvedValueOnce(null).mockResolvedValueOnce('candidate');
  expect(await jobViewer(true, String)).toEqual({ signedIn: false, profile: null });
  expect(await jobViewer(false, String)).toEqual({ signedIn: true, profile: null });
  expect(account).not.toHaveBeenCalled();
});

// SAFETY: mutation check: replaced the session ID with another ID -> uses the candidate session failed.
it('uses the candidate session and returns only the headline or job type when available', async () => {
  session.mockResolvedValue('candidate');
  read
    .mockResolvedValueOnce({ headline: ' AI engineer ', workType: 'ai' })
    .mockResolvedValueOnce({ headline: null, workType: 'ai' })
    .mockResolvedValueOnce({ headline: null, workType: null });
  expect(await jobViewer(true, String)).toEqual({ signedIn: true, profile: 'AI engineer' });
  expect(read).toHaveBeenCalledWith({ id: 'candidate' });
  expect(await jobViewer(true, () => 'AI engineering')).toEqual({ signedIn: true, profile: 'AI engineering' });
  expect(await jobViewer(true, String)).toEqual({ signedIn: true, profile: null });
});
