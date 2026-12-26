import { describe, expect, it, vi } from 'vitest';
import NotificationsPage from './page.tsx';

// AIV-P2-193: a signed-out visitor reads nothing and is sent to sign-in.
const read = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => null }));
vi.mock('@/server/candidateNotifications', () => ({ readMyNotifications: read }));
vi.mock('@/server/flags', () => ({ candidateSite: () => {} }));
vi.mock('./NotificationsView.tsx', () => ({ NotificationsView: () => null }));

describe('/candidates/me/notifications', () => {
  // SAFETY: mutation check: the page's redirect of a signed-out visitor removed -> this test failed
  it('Scenario: a signed-out visitor is sent to sign-in, and nothing is read', async () => {
    await expect(NotificationsPage()).rejects.toThrow('redirect /candidates/sign-in');
    expect(read).not.toHaveBeenCalled();
  });
});
