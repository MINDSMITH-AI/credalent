import { beforeEach, expect, it, vi } from 'vitest';
import { askQuestion, clearNotification, markAllRead, setEmailChoice } from './actions.ts';

// AIV-P2-193, AIV-P2-194: every action is closed while the pilot runs, before anything is read or written.
const site = vi.hoisted(() => ({ open: true, reads: vi.fn() }));
vi.mock('@/server/flags', () => ({
  candidateSite: () => {
    if (!site.open) throw new Error('not found');
  },
}));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => (site.reads(), 'account') }));
vi.mock('@/server/candidateNotifications', () => ({
  askAsMe: vi.fn(async () => ({ requestId: 'q' })),
  clearMyNotification: vi.fn(),
  markMyNotificationsRead: vi.fn(),
}));
vi.mock('@/server/candidateMutes', () => ({ setMyEmailChoice: vi.fn() }));
beforeEach(() => {
  site.open = true;
  site.reads.mockClear();
});

const ID = '0190d4a2-0000-7000-8000-00000000c193';
const actions = [
  () => markAllRead(),
  () => clearNotification(ID, false),
  () => setEmailChoice({ subject: 'news', email: false }),
  () => askQuestion({ requestKey: ID, text: 'Synthetic.' }),
];

// SAFETY: mutation check: candidateSite() removed from askQuestion -> this test failed
it('every action answers not found while the pilot runs, and reads no session', async () => {
  site.open = false;
  for (const act of actions) await expect(act()).rejects.toThrow('not found');
  expect(site.reads).not.toHaveBeenCalled();
});

it('acts when the candidate site is open, and refuses an id or switch that is not one', async () => {
  for (const act of actions) await expect(act()).resolves.toBeTruthy();
  await expect(clearNotification('not-an-id', false)).resolves.toBe('failed');
  await expect(setEmailChoice({ subject: 'interview', email: false })).resolves.toBe('failed');
});
