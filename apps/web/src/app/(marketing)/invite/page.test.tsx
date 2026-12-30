// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import InvitePage, { generateMetadata } from './page.tsx';
import WelcomePage from './welcome/page.tsx';

// AIV-P2-217: what /invite and /invite/welcome show for each invitation state, account and role. The modules are
// replaced; the acceptance rules are tests/integration/src/workspaces.test.ts. Synthetic cast.
const fake = vi.hoisted(() => ({
  allowed: true,
  google: false,
  user: null as { email: string; displayName: string | null } | null,
  // The person who sent the invitation (AIV-P2-209), read by `invitedBy`.
  inviter: null as { email: string; displayName: string | null } | null,
  found: null as unknown,
  find: vi.fn(),
  membership: null as unknown,
  jobs: 4,
  notifications: true,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));
vi.mock('@/features/join/services/limit.ts', () => ({ inviteAllowed: async () => fake.allowed }));
vi.mock('@/features/sign-in/services/startSignIn.ts', () => ({ startSignIn: async () => {} }));
vi.mock('@/features/sign-in/services/signOut.ts', () => ({ signOut: async () => {} }));
vi.mock('@/features/members/hooks/useAcceptController.ts', () => ({
  useAcceptController: () => ({ state: { error: null }, action: () => {}, pending: false }),
}));
vi.mock('@/features/shell/services/request.ts', () => ({ mayOpen: async () => fake.notifications }));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => (fake.user ? 'u-hana' : null),
  getIdentity: () => ({ getUser: async (id: string) => (id === 'u-ayesha' ? fake.inviter : fake.user) }),
  googleConfigured: () => fake.google,
}));
// Open jobs with an approved guide: the ones the jobs page opens on.
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({
    listJobsForDesk: async () =>
      Array.from({ length: fake.jobs }, () => ({ stage: 'open', rubric: { approved: true } })),
  }),
}));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ findInvitation: fake.find }),
  currentMembership: async () => fake.membership,
  inActiveWorkspace: async (fn: (ctx: unknown) => Promise<unknown>) =>
    fake.membership ? { value: await fn({}) } : null,
}));

const TOKEN = 'w.secret-token';
const invitation = (state: string, changes: Record<string, unknown> = {}) => ({
  state,
  workspaceName: 'Meridian Talent',
  invitation: {
    email: 'hana@example.com',
    role: 'recruiter',
    name: null,
    words: null,
    invitedBy: 'u-ayesha',
    ...changes,
  },
});
const open = () => InvitePage({ searchParams: Promise.resolve({ token: TOKEN }) } as never);

beforeEach(() => {
  Object.assign(fake, {
    allowed: true,
    google: false,
    user: null,
    inviter: null,
    membership: null,
    jobs: 4,
    notifications: true,
  });
  fake.find.mockReset().mockImplementation(async () => fake.found);
});
afterEach(cleanup);

describe('/invite', () => {
  // Scenario Outline: A link that no longer works.
  it.each(['expired', 'revoked', 'accepted'])(
    'an invitation that is %s reads "no longer valid" and names no workspace, role or email',
    async (state) => {
      fake.found = invitation(state);
      for (const user of [null, { email: 'hana@example.com', displayName: null }]) {
        fake.user = user;
        const page = await open();
        expect(page.type).toBe(StatusPage);
        render(await StatusPage(page.props as never));
        expect(
          screen.getByText('This invitation is no longer valid. Ask your workspace admin for a new one.'),
        ).toBeTruthy();
        expect(document.body.textContent).not.toMatch(/Meridian|Recruiter|hana@|Join/);
        cleanup();
      }
    },
  );

  it('an invalid invitation draws "Sign in" last (AIV-P2-248)', async () => {
    fake.found = invitation('expired');
    const page = await open();
    render(await StatusPage(page.props as never));
    const links = within(screen.getByRole('main')).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Go to Credalent', 'Sign in']);
  });

  // Scenario: Only methods that work.
  it('a visitor sees who invited them to what, email sign-in back to this link, and no Microsoft', async () => {
    fake.found = invitation('open');
    render(await open());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Join Meridian Talent');
    expect(screen.getByText('Meridian Talent invited you to Credalent as Recruiter.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue with email' }).getAttribute('href')).toBe(
      `/sign-in?${new URLSearchParams({ next: `/invite?token=${TOKEN}` })}`,
    );
    expect(screen.queryByText(/Microsoft/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
    expect(screen.getByText('Not expecting this? Close the page. Nothing happens.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('As a recruiter you can');
    // The invited address is not on the page (AGENTS.md 1.2), and no name is asked before sign-in.
    expect(document.body.innerHTML).not.toContain('hana@');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  // AIV-P2-209: who invited, and their words, on steps one and two.
  it('says who invited and shows their words as plain text, before and after sign-in', async () => {
    const words = 'Welcome! Start with the QA job: https://example.com <b>now</b>';
    fake.found = invitation('open', { words });
    fake.inviter = { email: 'ayesha@example.com', displayName: 'Ayesha Perera' };
    for (const user of [null, { email: 'hana@example.com', displayName: 'Hana Nasser' }]) {
      fake.user = user;
      render(await open());
      expect(screen.getByText('Ayesha Perera invited you to Meridian Talent as Recruiter.')).toBeTruthy();
      const quote = screen.getByText(`“${words}”`);
      expect(quote.tagName).toBe('BLOCKQUOTE');
      // Her own text only: no link and no markup is made from it.
      expect(within(quote).queryByRole('link')).toBeNull();
      expect(quote.querySelector('b')).toBeNull();
      expect(screen.getByText('Ayesha Perera', { selector: 'figcaption' })).toBeTruthy();
      expect(document.body.innerHTML).not.toContain('ayesha@');
      cleanup();
    }
  });

  it('an inviter with no name is not named by their email, and no words means no quote', async () => {
    fake.found = invitation('open', { words: 'Welcome!' });
    fake.inviter = { email: 'ayesha@example.com', displayName: null };
    render(await open());
    expect(screen.getByText('Meridian Talent invited you to Credalent as Recruiter.')).toBeTruthy();
    expect(screen.getByText('Meridian Talent', { selector: 'figcaption' })).toBeTruthy();
    expect(document.body.innerHTML).not.toContain('ayesha@');
    cleanup();

    fake.found = invitation('open');
    render(await open());
    expect(document.querySelector('blockquote')).toBeNull();
  });

  it('a wrong account is told to sign out and is not shown the words', async () => {
    fake.found = invitation('open', { words: 'Welcome!' });
    fake.inviter = { email: 'ayesha@example.com', displayName: 'Ayesha Perera' };
    fake.user = { email: 'omar@example.com', displayName: 'Omar Agency' };
    render(await open());
    expect(document.querySelector('blockquote')).toBeNull();
  });

  it('Google is offered where it is configured', async () => {
    fake.found = invitation('open');
    fake.google = true;
    render(await open());
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
  });

  // Scenario: Another account.
  it('another account reads that the invitation was sent to another address, with "Sign out" and no "Join"', async () => {
    fake.found = invitation('open');
    fake.user = { email: 'ayesha@example.com', displayName: 'Ayesha Perera' };
    render(await open());
    expect(screen.getByText(/^This invitation was sent to another email address\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join Meridian Talent' })).toBeNull();
    expect(document.body.innerHTML).not.toContain('hana@');
  });

  // Scenario: Join.
  it('the invited account with no name is asked for it beside "Join"; one with a name is not', async () => {
    fake.found = invitation('open', { name: 'Hana N' });
    fake.user = { email: 'hana@example.com', displayName: null };
    render(await open());
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    expect((screen.getByRole('textbox', { name: 'Your name' }) as HTMLInputElement).value).toBe('Hana N');
    expect(screen.getByRole('button', { name: 'Join Meridian Talent' })).toBeTruthy();
    cleanup();
    fake.user = { email: 'hana@example.com', displayName: 'Hana Nasser' };
    render(await open());
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Join Meridian Talent' })).toBeTruthy();
  });

  // SAFETY: mutation check: made the lookup ignore `limited` -> this test failed (the token was looked up)
  it('past the public limit nothing is looked up, and the page and its tab say so', async () => {
    fake.found = invitation('open');
    fake.allowed = false;
    const page = await open();
    expect(page.type).toBe(StatusPage);
    expect(page.props).toMatchObject({ title: 'Too many requests', body: 'Try again in a minute.' });
    expect((await generateMetadata({ searchParams: Promise.resolve({ token: TOKEN }) } as never)).title).toBe(
      'Too many requests',
    );
    expect(fake.find).not.toHaveBeenCalled();
  });
});

const member = (role: string, name = 'Hana Nasser') => ({ name, role, workspaceName: 'Meridian Talent' });

describe('/invite/welcome', () => {
  // Scenario: Join.
  it('a new recruiter reads "You are in, Hana", the three first steps and what a recruiter can do', async () => {
    fake.membership = member('recruiter');
    render(await WelcomePage());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('You are in, Hana');
    expect(screen.getByText('Three small things to start with.')).toBeTruthy();
    const steps = within(within(screen.getByRole('main')).getByRole('list')).getAllByRole('link');
    expect(steps.map((link) => [link.getAttribute('href'), link.querySelector('b')?.textContent])).toEqual([
      ['/app/jobs', 'Look at your 4 jobs'],
      ['/#why-trust-it', 'See how a score is made'],
      ['/app/notifications', 'Choose how we tell you things'],
    ]);
    const aside = within(screen.getByRole('complementary'));
    expect(aside.getByRole('heading', { level: 2 }).textContent).toBe('As a recruiter you can');
    expect(aside.getByText('Approve scoring guides and record decisions')).toBeTruthy();
    expect(aside.getByText('People decide. Credalent only suggests, and never rejects anyone.')).toBeTruthy();
  });

  // Scenario: First steps fit the role.
  it("an interviewer's steps and list are an interviewer's, with their own job count", async () => {
    fake.membership = member('interviewer');
    fake.jobs = 1;
    fake.notifications = false;
    render(await WelcomePage());
    expect(screen.getByText('Two small things to start with.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Look at your job/ }).getAttribute('href')).toBe('/app/jobs');
    expect(screen.queryByRole('link', { name: /Choose how we tell you things/ })).toBeNull();
    const aside = within(screen.getByRole('complementary'));
    expect(aside.getByRole('heading', { level: 2 }).textContent).toBe('As an interviewer you can');
    expect(aside.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Interview assigned candidates',
      'Fill in the scorecards',
      'Add notes on those candidates',
    ]);
    expect(aside.queryByText(/Create jobs|decisions|Add and remove/)).toBeNull();
  });

  it('an email is never used as a first name, and a role not known yet gets no list', async () => {
    fake.membership = member('auditor', 'hana@example.com');
    fake.jobs = 0;
    render(await WelcomePage());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('You are in');
    expect(screen.getByRole('link', { name: /Look at your jobs/ })).toBeTruthy();
    const aside = within(screen.getByRole('complementary'));
    expect(aside.getByRole('heading', { level: 2 }).textContent).toBe('You are a member of Meridian Talent');
    expect(aside.queryAllByRole('listitem')).toEqual([]);
    expect(aside.getByText('People decide. Credalent only suggests, and never rejects anyone.')).toBeTruthy();
  });

  it('with no workspace there is nothing to welcome to: the desk says how to get one', async () => {
    await expect(WelcomePage()).rejects.toThrow('NEXT_REDIRECT;/app');
  });
});
