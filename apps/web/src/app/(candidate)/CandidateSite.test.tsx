// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CandidateSite } from './CandidateSite.tsx';

let pathname = '/candidates';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
afterEach(() => {
  cleanup(); // Vitest globals are off, so Testing Library cannot register its own cleanup.
  pathname = '/candidates';
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const renderSite = (signedIn: boolean) =>
  render(
    <CandidateSite intl={intl} signedIn={signedIn} signOutAction={signOut} year={2026} themeControl={null}>
      <p>Page body</p>
    </CandidateSite>,
  );
const signOut = vi.fn(async () => undefined);
const header = () => within(screen.getByRole('banner'));

describe('CandidateSite', () => {
  it('shows the candidate navigation, Sign in and Create free account when signed out (AIV-P1-348)', () => {
    renderSite(false);
    expect(header().getByRole('link', { name: /^Credalent for candidates/ })).toHaveProperty('pathname', '/candidates');
    const nav = within(screen.getByRole('navigation', { name: 'Candidate site' }));
    expect(nav.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Jobs',
      'Sign in',
      'Create free account',
    ]);
    expect(nav.getByRole('link', { name: 'Sign in' })).toHaveProperty('pathname', '/candidates/sign-in');
    expect(screen.queryByRole('link', { name: 'My applications' })).toBeNull();
  });

  // mutation check: swapped the signedIn branch in CandidateShell -> both header tests failed
  it('shows My applications in place of Create account when signed in (AIV-P3-012)', () => {
    renderSite(true);
    expect(header().getByRole('link', { name: 'My applications' })).toHaveProperty('pathname', '/candidates/me');
    expect(screen.queryByRole('link', { name: 'Create free account' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    expect(header().getByRole('button', { name: 'Sign out' })).toBeDefined();
  });

  it('offers Sign out only when signed in', () => {
    renderSite(false);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });

  it('shows the shared footer: year, residency, Jobs, For recruiters, Privacy, Terms and Contact (AIV-P1-334)', () => {
    renderSite(false);
    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByText('© 2026 Credalent')).toBeDefined();
    expect(footer.getByText('Data stays in the UAE')).toBeDefined();
    expect(footer.queryByText(/Paying never changes/)).toBeNull();
    expect(footer.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Jobs',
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
      within(screen.getByRole('navigation', { name: 'Candidate site' })).getByRole('link', { name: 'Jobs' }),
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
