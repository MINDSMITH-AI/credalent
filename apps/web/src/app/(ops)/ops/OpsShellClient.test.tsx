// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_SECTIONS, OPS_NAV_GROUPS, OPS_SECTIONS, sectionsFor } from '@/features/ops/domain/ops.ts';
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

const ALL = [...OPS_SECTIONS, ...BILLING_SECTIONS];
const show = (path = '/ops', billing = false, sections: typeof ALL = ALL, supportOpen: number | null = null) => {
  pathname = path;
  return render(
    <IntlProvider {...intl}>
      <OpsShellClient
        operator={{ name: 'Pia Platform', email: 'pia.platform@example.com' }}
        billing={billing}
        sections={sections}
        theme="light"
        supportOpen={supportOpen}
      >
        <p>Page</p>
      </OpsShellClient>
    </IntlProvider>,
  );
};
const nav = () => screen.getByRole('navigation', { name: 'Operations' });
const linkTo = (name: string) => within(nav()).getByRole('link', { name });
/** Each group's name with its links, as a screen reader reads the lists. */
const groups = () =>
  within(nav())
    .getAllByRole('list')
    .filter((list) => list.hasAttribute('aria-labelledby'))
    .map((list) => [
      document.getElementById(list.getAttribute('aria-labelledby') ?? '')?.textContent,
      ...within(list)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ]);

describe('The console shell', () => {
  // AIV-P2-221 Scenarios: The groups; Billing screens off.
  it('groups the built pages as the artboards do, with no billing group in the pilot', () => {
    show();
    expect(within(nav()).getByRole('link', { name: 'Credalent Operations' })).toBeTruthy();
    expect(groups()).toEqual([
      ['Platform', 'Overview', 'Audit log'],
      ['Customers', 'Workspaces', 'Approvals'],
      ['Messages', 'Support', 'Notifications'],
      ['Trust', 'Moderation'],
      ['Quality', 'Master data', 'Scoring quality'],
    ]);
  });

  // Owner, 24 Dec 2026: the billing screens were built but nothing in the console led to them.
  it('with the pilot off, links the plans and the feature master last, and marks the one in view', () => {
    show('/ops/billing/features', true);
    expect(groups().at(-1)).toEqual(['Subscription', 'Plans', 'Feature master']);
    expect(linkTo('Plans').getAttribute('href')).toBe('/ops/billing/plans');
    expect(linkTo('Feature master').getAttribute('href')).toBe('/ops/billing/features');
    expect(linkTo('Feature master').getAttribute('aria-current')).toBe('page');
  });

  // AIV-P2-187: the open count beside Support; none, or one that could not be read, shows no number.
  it('shows how many support requests are open', () => {
    show('/ops/support/0190d4a2-0000-7000-8000-00000000c001', false, ALL, 7);
    const link = within(nav()).getByRole('link', { name: 'Support 7' });
    expect(link.getAttribute('aria-current')).toBe('page');
    cleanup();
    show('/ops', false, ALL, 0);
    expect(within(nav()).getByRole('link', { name: 'Support' }).textContent).toBe('Support');
  });

  // AIV-P2-199 Scenario: The menu matches the permissions.
  it('Support sees no "Master data", "Scoring quality" or "Plans" item', () => {
    show('/ops', true, sectionsFor('support'));
    expect(groups()).toEqual([
      ['Platform', 'Overview'],
      ['Customers', 'Workspaces'],
      ['Messages', 'Support'],
    ]);
  });

  it('every built section is in one group', () => {
    const listed = OPS_NAV_GROUPS.flatMap((group): string[] => [...group.items]);
    expect(listed.toSorted()).toEqual(['home', ...ALL].toSorted());
  });

  it('an Owner loses nothing: every section is linked', () => {
    expect(sectionsFor('owner')).toEqual([...OPS_SECTIONS, ...BILLING_SECTIONS]);
    // AIV-P2-190: Marketing writes news.
    expect(sectionsFor('marketing')).toEqual(['notifications']);
  });

  it('marks the current section, also for a nested page', () => {
    show('/ops/master-data/versions');
    expect(within(nav()).getByRole('link', { name: 'Master data' }).getAttribute('aria-current')).toBe('page');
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
