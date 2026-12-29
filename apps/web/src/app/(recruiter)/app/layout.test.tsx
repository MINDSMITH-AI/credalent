import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import RecruiterLayout from './layout.tsx';

// AIV-P0-010, AIV-P2-058: a signed-in user with no workspace is told so; a platform operator goes to the console.
const state = vi.hoisted(() => ({
  operator: false,
  offers: [] as { workspaceId: string; waiting: boolean; ask: string; waitingText: string }[],
  asker: null as unknown,
  paused: [] as { id: string; name: string }[],
  member: null as unknown,
  reason: null as string | null,
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => 'u1',
  getIdentity: () => ({ getUser: async () => ({ id: 'u1', email: 'huda@example.com', displayName: 'Huda' }) }),
}));
vi.mock('@/features/shell/services/request.ts', () => ({
  currentMember: async () => state.member,
  switcherWorkspaces: async () => [
    { id: 'w1', name: 'Gulf Talent Partners', current: true },
    { id: 'w2', name: 'Meridian Talent', current: false },
  ],
}));
vi.mock('@/features/shell/services/switchWorkspace.ts', () => ({ switchWorkspace: async () => {} }));
vi.mock('@/server/workspace', async (actual) => ({
  ...(await actual<typeof import('@/server/workspace')>()),
  operatorReason: async () => state.reason,
  getWorkspaces: () => ({ listMyPausedWorkspaces: async (userId: string) => (userId === 'u1' ? state.paused : []) }),
}));
vi.mock('@/server/operator', () => ({ isPlatformOperator: async () => state.operator }));
vi.mock('@/features/members/services/loadJoinOffers.ts', () => ({
  loadJoinOffers: async (user: unknown) => {
    state.asker = user;
    return state.offers;
  },
}));
vi.mock('@/server/jobs', () => ({ getCatalogue: () => ({ getPublishedCatalogue: async () => null }) }));
vi.mock('@credalent/jobs', async (actual) => ({
  ...(await actual<typeof import('@credalent/jobs')>()),
  jobTypeChoices: () => [],
}));

describe('a signed-in user with no workspace', () => {
  // SAFETY: mutation check: made the /app no-workspace redirect to /ops unconditional (dropped isPlatformOperator,
  // AIV-P2-058) -> this test failed
  it('gets the page that says so, not the console', async () => {
    state.operator = false;
    const page = (await RecruiterLayout({ children: null })) as ReactElement<{
      title: string;
      children: (ReactElement<{ children: string }> | false)[];
    }>;
    expect(page.props.title).toBe('Create workspace');
    const [offers, , joining] = page.props.children;
    expect(joining && joining.props.children).toBe(
      'Joining a team instead? Ask your workspace admin to add you to their workspace.',
    );
    // AIV-P2-218, "No hint to outsiders": with nothing offered the page says nothing about asking.
    expect(offers).toBe(false);
  });

  // AIV-P2-218: whose offers are read is the session's user, from identity.
  it('is offered what their own account may ask to join', async () => {
    state.operator = false;
    state.offers = [
      {
        workspaceId: 'w1',
        waiting: false,
        ask: 'Ask to join Meridian Talent',
        waitingText: 'Your request to join Meridian Talent is waiting for an answer.',
      },
    ];
    const page = (await RecruiterLayout({ children: null })) as ReactElement<{
      children: ReactElement<{ offers: unknown }>[];
    }>;
    expect(page.props.children[0]?.props.offers).toBe(state.offers);
    expect(state.asker).toMatchObject({ id: 'u1', email: 'huda@example.com' });
    state.offers = [];
  });

  // SAFETY: mutation check: removed the paused branch from the layout -> this test failed (it offered "Create workspace")
  it('is told that their access is paused, with a way to sign out and no create form (AIV-P2-212)', async () => {
    state.operator = false;
    state.paused = [{ id: 'w1', name: 'Meridian Talent' }];
    const html = renderToStaticMarkup(await RecruiterLayout({ children: null }));
    state.paused = [];
    expect(html).toContain('Your access to Meridian Talent is paused. Ask your workspace admin.');
    expect(html).toContain('Sign out');
    expect(html).not.toContain('Create');
  });

  it('may still ask to join another workspace of their company while paused in one', async () => {
    state.operator = false;
    state.paused = [{ id: 'w1', name: 'Meridian Talent' }];
    state.offers = [
      { workspaceId: 'w2', waiting: false, ask: 'Ask to join Gulf Talent Partners', waitingText: 'Waiting' },
    ];
    const page = (await RecruiterLayout({ children: null })) as ReactElement<{
      body: string;
      children: [ReactElement<{ offers: unknown }>];
    }>;
    expect(page.props.body).toContain('Your access to Meridian Talent is paused.');
    expect(page.props.children[0].props.offers).toBe(state.offers);
    state.paused = [];
    state.offers = [];
  });

  it('goes to the console when they are a platform operator', async () => {
    state.operator = true;
    await expect(RecruiterLayout({ children: null })).rejects.toThrow('NEXT_REDIRECT;/ops');
  });
});

const suspendedPage = async () => {
  state.member = { workspace: { id: 'w1', status: 'suspended' } };
  const html = renderToStaticMarkup(await RecruiterLayout({ children: 'PAGE BODY' }));
  state.member = null;
  return html;
};

describe('a member of a suspended workspace (AIV-P2-037)', () => {
  // SAFETY: mutation check: removed the suspended branch from the layout -> these tests failed
  it('sees that it is paused, the reason, their other workspace and sign out, and no page', async () => {
    state.reason = 'Pilot ended on 30 Nov 2026';
    const html = await suspendedPage();
    expect(html).toContain('This workspace is paused by Credalent.');
    expect(html).toContain('Reason: Pilot ended on 30 Nov 2026');
    expect(html).toContain('Meridian Talent');
    expect(html).not.toContain('Gulf Talent Partners');
    expect(html).toContain('Sign out');
    expect(html).not.toContain('PAGE BODY');
  });

  it('with no reason written for members, says what is so and shows none', async () => {
    state.reason = null;
    const html = await suspendedPage();
    expect(html).toContain('Nothing in it can be opened until Credalent reactivates it.');
    expect(html).not.toContain('Reason:');
  });
});
