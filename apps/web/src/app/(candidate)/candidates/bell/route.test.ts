import { beforeEach, expect, it, vi } from 'vitest';
import { GET } from './route.ts';

// AIV-P2-247: the candidate bell's number, for the candidate session only. Synthetic ids.
const site = vi.hoisted(() => ({
  open: true,
  userId: null as string | null,
  count: vi.fn(async (_id: string) => ({
    items: [{ needsYou: true, jobTitle: 'Payments Engineer' }, { needsYou: true }, { needsYou: false }],
  })),
}));
vi.mock('@/server/flags', () => ({
  candidateSite: () => {
    if (!site.open) throw new Error('not found');
  },
}));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => site.userId }));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => {} }));
vi.mock('@credalent/observability', () => ({ log: { warn: () => {} } }));
vi.mock('@/server/candidateNotifications', () => ({ readMyNotifications: (id: string) => site.count(id) }));
beforeEach(() => {
  site.open = true;
  site.userId = null;
  site.count.mockClear();
});

// SAFETY: mutation check: the `if (!userId)` refusal removed from GET -> this test failed (the count was read)
it('answers 401 and reads nothing with no candidate session', async () => {
  const response = await GET();
  expect(response.status).toBe(401);
  expect(site.count).not.toHaveBeenCalled();
});

it("answers the signed-in candidate's own number and nothing else, never cached", async () => {
  site.userId = 'account-1';
  const response = await GET();
  expect(await response.json()).toEqual({ waiting: 2 });
  expect(site.count).toHaveBeenCalledWith('account-1');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
});

it('answers 500 with nothing of the error when the read fails', async () => {
  site.userId = 'account-1';
  site.count.mockRejectedValueOnce(new Error('Payments Engineer'));
  const response = await GET();
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain('Payments');
});

// SAFETY: mutation check: candidateSite() removed from GET -> this test failed
it('is closed while the pilot runs', async () => {
  site.open = false;
  site.userId = 'account-1';
  await expect(GET()).rejects.toThrow('not found');
  expect(site.count).not.toHaveBeenCalled();
});
