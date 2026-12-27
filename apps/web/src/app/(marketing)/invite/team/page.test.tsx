// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import TeamInvitePage, { generateMetadata } from './page.tsx';

// AIV-P2-202: what /invite/team shows for each state of an operator invitation and of the session. The ops module is
// replaced; the acceptance rules are tests/integration/src/ops-team.test.ts. Synthetic cast (personas.md).
const fake = vi.hoisted(() => ({
  allowed: true,
  user: null as { email: string } | null,
  proof: null as { mfaAt: number | null } | null,
  find: vi.fn(async (_token: string): Promise<unknown> => null),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/features/join/services/limit.ts', () => ({ inviteAllowed: async () => fake.allowed }));
vi.mock('@/features/sign-in/services/signOut.ts', () => ({ signOut: async () => {} }));
vi.mock('@/features/join/hooks/useJoinTeamController.ts', () => ({
  useJoinTeamController: () => ({ state: { error: null }, action: () => {}, pending: false }),
}));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => (fake.user ? 'u-adam' : null),
  getIdentity: () => ({ getUser: async () => fake.user }),
  sessionProof: async () => fake.proof,
}));
vi.mock('@/server/operatorTeam', () => ({ getTeamInvitations: () => ({ findInvitation: fake.find }) }));

const TOKEN = 'c3ludGhldGlj';
const open = { invitation: { email: 'adam@example.com', role: 'sales' }, open: true };
// Each test uses its own token: the page memoises one lookup per request.
let n = 0;
const page = async (token: string | null = `${TOKEN}${n++}`) => {
  const element = await TeamInvitePage({ searchParams: Promise.resolve(token === null ? {} : { token }) } as never);
  // Every state is the shared status page, an async server component: rendered here as the framework would.
  expect(element.type).toBe(StatusPage);
  return render(await StatusPage(element.props as never));
};
const main = () => document.body.textContent ?? '';

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  fake.allowed = true;
  fake.user = null;
  fake.proof = null;
  fake.find.mockResolvedValue(open);
});

describe('Scenario: Only the invited person can accept, once', () => {
  it('an open link with no session names the role only, and asks to sign in and come back to the link', async () => {
    const token = `${TOKEN}-signin`;
    await page(token);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Join the Credalent team');
    expect(main()).toContain('You are invited to the team that runs Credalent, as Sales.');
    // The invited address is never in the page: anyone may hold the link.
    expect(main()).not.toContain('adam@example.com');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe(
      `/sign-in?next=${encodeURIComponent(`/invite/team?token=${token}`)}`,
    );
  });

  it('signed in as the invited address with two-step sign-in: "Join the team", with no axe violation', async () => {
    fake.user = { email: 'adam@example.com' };
    fake.proof = { mfaAt: 1_798_275_600 };
    const { container } = await page();
    expect(screen.getByRole('button', { name: 'Join the team' })).toBeTruthy();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  // SAFETY: mutation check: removed the `user.email !== found.invitation.email` test from the page -> this test failed ("Join the team" was offered)
  it('signing in as another email reads "This invitation is no longer valid." and offers no way to join', async () => {
    fake.user = { email: 'nadia@example.com' };
    fake.proof = { mfaAt: 1_798_275_600 };
    await page();
    expect(main()).toContain('This invitation is no longer valid.');
    expect(screen.queryByRole('button', { name: 'Join the team' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(main()).not.toContain('Sales');
  });

  it.each([
    ['after 7 days, after "Take back", or a second time', { ...open, open: false }],
    ['a link that matches nothing', null],
  ])('%s: the page reads "This invitation is no longer valid."', async (_name, found) => {
    fake.find.mockResolvedValue(found);
    await page();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Invitation not valid');
    expect(main()).toContain('This invitation is no longer valid.');
    expect(screen.queryByRole('button', { name: 'Join the team' })).toBeNull();
  });

  it('no token reads the same, and looks nothing up', async () => {
    await page(null);
    expect(main()).toContain('This invitation is no longer valid.');
    expect(fake.find).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the `sessionProof` branch from the page -> this test failed ("Join the team" was offered)
  it('the invited address without a second step is told to sign in with two steps, and is not offered "Join"', async () => {
    fake.user = { email: 'adam@example.com' };
    fake.proof = { mfaAt: null };
    await page();
    expect(main()).toContain('Joining the team needs two-step sign-in');
    expect(screen.queryByRole('button', { name: 'Join the team' })).toBeNull();
  });

  it('past the lookup budget nothing is read; the tab title says whether the link is valid', async () => {
    fake.allowed = false;
    await page();
    expect(main()).toContain('Try again in a minute.');
    expect(fake.find).not.toHaveBeenCalled();
    fake.allowed = true;
    const title = async (found: unknown) => {
      fake.find.mockResolvedValue(found);
      return (await generateMetadata({ searchParams: Promise.resolve({ token: `${TOKEN}${n++}` }) } as never)).title;
    };
    expect(await title(open)).toBe('Join the Credalent team');
    expect(await title(null)).toBe('Invitation not valid');
    // The title follows the page: the invited address reads "Join", another account "not valid".
    fake.user = { email: 'adam@example.com' };
    expect(await title(open)).toBe('Join the Credalent team');
    fake.user = { email: 'nadia@example.com' };
    expect(await title(open)).toBe('Invitation not valid');
  });
});
