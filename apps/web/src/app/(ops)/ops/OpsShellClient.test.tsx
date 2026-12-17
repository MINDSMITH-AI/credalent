// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OpsShellClient } from './OpsShellClient.tsx';

// AIV-P1-335, AIV-P1-359: the operator console is the shared shell with its own navigation. Synthetic operator.
let pathname = '/ops';
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/features/shell/services/theme.ts', () => ({ setTheme: async () => {} }));
const signOut = vi.fn(async () => {});
vi.mock('@/features/sign-in/services/signOut.ts', () => ({ signOut: () => signOut() }));
beforeEach(() => {
  // jsdom has no matchMedia; the theme switch reads it.
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: false,
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (path = '/ops') => {
  pathname = path;
  return render(
    <IntlProvider {...intl}>
      <OpsShellClient operator={{ name: 'Pia Platform', email: 'pia.platform@example.com' }} theme="light">
        <p>Page</p>
      </OpsShellClient>
    </IntlProvider>,
  );
};
const nav = () => screen.getByRole('navigation', { name: 'Operations' });

describe('The console shell', () => {
  it('shows the Operations lockup and lists the built sections as the artboard names them, no "Coming later"', () => {
    show();
    expect(within(nav()).getByRole('link', { name: 'Credalent Operations' })).toBeTruthy();
    expect(
      within(nav())
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'Credalent Operations',
      'Overview',
      'Workspaces',
      'Approvals',
      'Moderation',
      'Competency library',
      'Audit log',
      'Scoring quality',
    ]);
    expect(nav().textContent).not.toMatch(/Coming later|Master data|Billing|Credalent operations/);
  });

  it('marks the current section, also for a nested page', () => {
    show('/ops/master-data/versions');
    expect(within(nav()).getByRole('link', { name: 'Competency library' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav()).getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBeNull();
  });

  // SAFETY: mutation check: removed the operator identity block in AppShell -> this test failed
  it('shows only the signed-in operator, above Sign out, with the metadata-only reminder', () => {
    show();
    const text = nav().textContent ?? '';
    expect(text).toContain('Pia Platform');
    expect(text).toContain('pia.platform@example.com');
    expect(text).toContain('Platform metadata only. Candidate data never appears here.');
    expect(text.indexOf('pia.platform@example.com')).toBeLessThan(text.indexOf('Sign out'));
  });

  it('has no workspace switcher, search or recruiter links, and a labelled Menu button for a phone', () => {
    show();
    expect(screen.queryByRole('search')).toBeNull();
    expect(screen.queryByText('Synthetic demo data')).toBeNull();
    expect(screen.queryByRole('link', { name: /My desk|Jobs|Settings/ })).toBeNull();
    const menu = screen.getByRole('button', { name: 'Open menu' });
    expect(menu.textContent).toBe('Menu');
    expect(menu.getAttribute('aria-controls')).toBe(nav().id);
  });

  it('Sign out calls the sign-out action', async () => {
    show();
    await userEvent.click(within(nav()).getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledOnce();
  });
});
