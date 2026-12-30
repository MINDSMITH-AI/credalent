// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CandidateLayout from './layout.tsx';

// AIV-P2-193: the layout decides who gets the bell and its number; the header only draws what it is given.
const session = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
const read = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/jobs',
  useRouter: () => ({ refresh: () => {} }),
  unstable_rethrow: () => {},
}));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: session }));
vi.mock('@/server/candidateNotifications', () => ({ readMyNotifications: read }));
vi.mock('@/server/flags', () => ({ candidateSite: () => {}, pilotMode: () => false }));
vi.mock('@/features/candidate-sign-in/services/candidateSignOut.ts', () => ({ candidateSignOut: async () => {} }));
vi.mock('../ThemeControl.tsx', () => ({ ThemeControl: () => null }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const show = async () => render(await CandidateLayout({ children: <p>Page</p> }));
const bell = () => screen.queryByRole('link', { name: /^Notifications/ });

// SAFETY: mutation check: drew the bell without the `signedIn &&` in layout.tsx -> this test failed
it('gives a signed-out visitor no bell, and reads nothing for them', async () => {
  session.mockResolvedValue(null);
  await show();
  expect(bell()).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it('gives a signed-in candidate the bell with how many need them', async () => {
  session.mockResolvedValue('user-1');
  read.mockResolvedValue({ items: [{ needsYou: true }, { needsYou: true }, { needsYou: false }] });
  await show();
  expect(bell()?.getAttribute('aria-label')).toBe('Notifications, 2 new');
});

it('keeps the bell, without a number, when the count cannot be read', async () => {
  session.mockResolvedValue('user-1');
  read.mockRejectedValue(new Error('down'));
  await show();
  expect(bell()?.getAttribute('aria-label')).toBe('Notifications');
});
