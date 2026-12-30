// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NotificationsBell } from '@/features/candidate-shell/components/NotificationsBell.tsx';
import { HomeView } from './candidates/HomeView.tsx';
import { CandidateSite } from './CandidateSite.tsx';

let pathname = '/candidates';
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ refresh: () => {} }) }));
afterEach(() => {
  cleanup(); // Vitest globals are off, so Testing Library cannot register its own cleanup.
  pathname = '/candidates';
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const renderSite = (signedIn: boolean, children = <p>Page body</p>) =>
  render(
    <CandidateSite
      intl={intl}
      signedIn={signedIn}
      signOutAction={signOut}
      bell={signedIn && <NotificationsBell word="Notifications" label="Notifications, 2 new" count={2} />}
      copyright="© 2026 Credalent"
      themeControl={null}
    >
      {children}
    </CandidateSite>,
  );
const signOut = vi.fn(async () => undefined);
const header = () => within(screen.getByRole('banner'));

describe('CandidateSite', () => {
  it.each([
    [false, 'Create free account', '/candidates/signup'],
    [true, 'My applications', '/candidates/me'],
  ] as const)('uses the home action for signedIn=%s', (signedIn, label, destination) => {
    renderSite(signedIn, <HomeView newJobs={[]} />);
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('link', { name: label }).getAttribute('href')).toBe(destination);
  });

  it('AIV-P2-193: the header draws the bell it is given, with how many need the candidate', () => {
    renderSite(true);
    const bell = header().getByRole('link', { name: 'Notifications, 2 new' });
    expect(bell.getAttribute('href')).toBe('/candidates/me/notifications');
    expect(bell.textContent).toBe('Notifications2');
  });

  it('Scenario: Signed-out candidate: Jobs, Sign in and Create account, and no account menu', () => {
    renderSite(false);
    expect(header().getByRole('link', { name: /^Credalent for candidates/ })).toHaveProperty('pathname', '/candidates');
    const nav = within(screen.getByRole('navigation', { name: 'Candidate site' }));
    expect(nav.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Browse jobs',
      'Free CV check',
      'Plans',
      'How it works',
      'FAQs',
      'For recruiters',
      'Sign in',
      'Create free account',
    ]);
    expect(nav.getByRole('link', { name: 'Sign in' })).toHaveProperty('pathname', '/candidates/sign-in');
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'My applications' })).toBeNull();
  });

  // mutation check: swapped the signedIn branch in CandidateShell -> both header tests failed
  it('signed in: Jobs and My applications are links, the account menu replaces Create account (AIV-P3-012)', async () => {
    renderSite(true);
    const nav = within(screen.getByRole('navigation', { name: 'Candidate site' }));
    expect(nav.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Browse jobs',
      'Free CV check',
      'Plans',
      'My applications',
      'How it works',
      'FAQs',
      'For recruiters',
      'Notifications2',
    ]);
    expect(nav.getByRole('link', { name: 'My applications' })).toHaveProperty('pathname', '/candidates/me');
    expect(screen.queryByRole('link', { name: 'Create free account' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    expect(nav.getByRole('button', { name: 'Account' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('Scenario: Candidate account menu: opens from the keyboard with My applications and Sign out, Escape closes it', async () => {
    const user = userEvent.setup();
    renderSite(true);
    const account = screen.getByRole('button', { name: 'Account' });
    account.focus();
    await user.keyboard('{Enter}');
    expect(account.getAttribute('aria-expanded')).toBe('true');
    const panel = within(document.getElementById(account.getAttribute('aria-controls') ?? '') as HTMLElement);
    expect(screen.getAllByRole('link', { name: 'My applications' })).toHaveLength(2); // the header link and the menu item
    expect(document.activeElement).toBe(panel.getByRole('link', { name: 'My applications' }));
    expect(panel.getByRole('button', { name: 'Sign out' })).toBeDefined();
    await user.keyboard('{Escape}');
    expect(account.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(account);
  });

  it('closes the nested account menu before the mobile navigation and restores focus at each step', async () => {
    const user = userEvent.setup();
    renderSite(true);
    const menu = header().getByRole('button', { name: 'Menu' });
    menu.focus();
    await user.keyboard('{Enter}');
    const account = header().getByRole('button', { name: 'Account' });
    account.focus();
    await user.keyboard('{Enter}');
    expect(account.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('{Escape}');
    expect(account.getAttribute('aria-expanded')).toBe('false');
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(account);
    await user.keyboard('{Escape}');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);
  });

  it('Sign out is only in the account menu, and only when signed in', async () => {
    renderSite(false);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    cleanup();
    renderSite(true);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull(); // behind the closed menu
    await userEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(screen.getAllByRole('button', { name: 'Sign out' })).toHaveLength(1);
  });

  it('shows the shared footer: year, residency, Jobs, Plans, For recruiters, Privacy, Terms and Contact (AIV-P1-334)', () => {
    renderSite(false);
    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByText('© 2026 Credalent')).toBeDefined();
    expect(footer.getByText('Data stays in the UAE')).toBeDefined();
    expect(footer.queryByText(/Paying never changes/)).toBeNull();
    expect(footer.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Jobs',
      'Plans',
      'For recruiters',
      'Privacy',
      'Terms',
      'Contact',
    ]);
  });

  it('marks the current section, including the pages under it', () => {
    pathname = '/jobs/qa-lead';
    renderSite(false);
    const nav = within(screen.getByRole('navigation', { name: 'Candidate site' }));
    expect(nav.getByRole('link', { name: 'Jobs' }).getAttribute('aria-current')).toBe('page');
  });

  it('Scenario: Candidate nav active state: only the current link has aria-current, and no state changes its weight', () => {
    pathname = '/candidates/me';
    renderSite(true);
    const nav = within(screen.getByRole('navigation', { name: 'Candidate site' }));
    expect(nav.getByRole('link', { name: 'My applications' }).getAttribute('aria-current')).toBe('page');
    expect(nav.getByRole('link', { name: 'Jobs' }).hasAttribute('aria-current')).toBe(false);
    // The same classes in every state, with no weight in the current-page variant, so nothing shifts sideways.
    expect(nav.getByRole('link', { name: 'Jobs' }).className).not.toMatch(/current=page\]:font-/);
  });

  it('carries none of the recruiter chrome', () => {
    renderSite(false);
    expect(screen.queryByRole('button', { name: 'Ask Credalent' })).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Primary' })).toBeNull();
    expect(screen.queryByText('Synthetic demo data')).toBeNull();
  });

  it('opens the menu from the keyboard, focuses its first link, and Escape closes it back to the button', async () => {
    const user = userEvent.setup();
    renderSite(false);
    const menu = screen.getByRole('button', { name: 'Menu' });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    menu.focus();
    await user.keyboard('{Enter}');
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(
      within(screen.getByRole('navigation', { name: 'Candidate site' })).getByRole('link', { name: 'Browse jobs' }),
    );
    await user.keyboard('{Escape}');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);
  });

  it('makes main the target of the root layout skip link', () => {
    renderSite(false);
    expect(screen.getByRole('main').id).toBe('content');
  });
});
