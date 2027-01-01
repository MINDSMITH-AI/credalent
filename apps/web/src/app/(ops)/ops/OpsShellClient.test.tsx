// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_SECTIONS, OPS_NAV_GROUPS, OPS_SECTIONS, sectionsFor } from '@/features/ops/domain/ops.ts';
import { bellChanged } from '@/features/ops/services/bellCount.ts';
import { OpsShellClient } from './OpsShellClient.tsx';

// AIV-P1-335, AIV-P1-359: the operator console is the shared shell with its own navigation. Synthetic operator.
let pathname = '/ops';
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/features/shell/services/theme.ts', () => ({ setTheme: async () => {} }));
const signOut = vi.fn(async () => {});
vi.mock('@/features/ops/services/searchConsole.ts', () => ({
  searchConsole: async () => ({
    workspaces: [{ id: 'w1', name: 'Gulf Talent Partners', type: 'agency' }],
    requests: [],
    support: [],
    more: false,
  }),
}));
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
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const ALL = [...OPS_SECTIONS, ...BILLING_SECTIONS];
const show = (
  path = '/ops',
  billing = false,
  sections: typeof ALL = ALL,
  supportOpen: number | null = null,
  canSearch = false,
) => {
  pathname = path;
  return render(
    <IntlProvider {...intl}>
      <OpsShellClient
        operator={{ name: 'Pia Platform', email: 'pia.platform@example.com' }}
        billing={billing}
        sections={sections}
        theme="light"
        supportOpen={supportOpen}
        canSearch={canSearch}
      >
        <p>Page</p>
      </OpsShellClient>
    </IntlProvider>,
  );
};
const nav = () => screen.getByRole('navigation', { name: 'Operations' });
// The panel the avatar opens (owner, 27 Dec 2026).
const account = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Your account, signed in as Pia Platform' }));
  return screen.getByRole('dialog', { name: 'Your account, signed in as Pia Platform' });
};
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
  it('groups the built pages in the order an operator works, with no billing group in the pilot', () => {
    show();
    expect(within(nav()).getByRole('link', { name: 'Credalent Operations' })).toBeTruthy();
    expect(groups()).toEqual([
      ['Platform', 'Overview', 'Business'],
      ['Customers', 'Workspaces', 'Approvals', 'Job requests'],
      // Owner, 1 Jan 2027 (AIV-P2-253): Quality sits above Messages, and holds "AI quality and cost".
      ['Quality', 'Master data', 'Scoring quality', 'AI quality and cost'],
      ['Messages', 'Support', 'Notifications'],
      ['Trust', 'Moderation', 'Privacy requests'],
      ['Administration', 'Team', 'System health', 'Audit log', 'Parked events'],
    ]);
  });

  // Owner, 24 Dec 2026: the billing screens were built but nothing in the console led to them.
  // AIV-P1-770: the feature master and Countries and VAT are master data, so the menu has no item of their own for them.
  it('with the pilot off, links the billing pages after Customers, and marks Master data on the lists it holds', () => {
    show('/ops/billing/features', true);
    expect(groups()[2]).toEqual(['Subscription', 'Billing', 'Invoices', 'Transactions', 'Plans']);
    expect(groups().map(([name]) => name)).toEqual([
      'Platform',
      'Customers',
      'Subscription',
      'Quality',
      'Messages',
      'Trust',
      'Administration',
    ]);
    // AIV-P1-762: 36 px with a mouse only; 44 px otherwise.
    expect(linkTo('Plans').className.split(' ')).toEqual(expect.arrayContaining(['h-11', 'pointer-fine:h-9']));
    expect(linkTo('Plans').getAttribute('href')).toBe('/ops/billing/plans');
    expect(linkTo('Master data').getAttribute('aria-current')).toBe('page');
  });

  // AIV-P2-250: the bell's own count, so an approval that comes or goes changes the menu without a reload.
  it('says how many approvals wait, follows one that is decided, and shows no number for none or an unread count', async () => {
    let approvals: number | null = 2;
    vi.stubGlobal('fetch', async () => Response.json({ waiting: 3, approvals, partial: approvals === null }));
    show('/ops/approvals');
    expect(await within(nav()).findByRole('link', { name: 'Approvals 2' })).toBeTruthy();
    approvals = 1;
    act(bellChanged);
    expect(await within(nav()).findByRole('link', { name: 'Approvals 1' })).toBeTruthy();
    approvals = 0;
    act(bellChanged);
    expect(await within(nav()).findByRole('link', { name: 'Approvals' })).toBeTruthy();
    approvals = 3;
    act(bellChanged);
    expect(await within(nav()).findByRole('link', { name: 'Approvals 3' })).toBeTruthy();
    approvals = null;
    act(bellChanged);
    expect(await within(nav()).findByRole('link', { name: 'Approvals' })).toBeTruthy();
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
    // AIV-P2-190: Marketing writes news; AIV-P2-222: and reads the business pages.
    expect(sectionsFor('marketing')).toEqual(['business', 'notifications']);
  });

  it('marks the current section, also for a nested page', () => {
    show('/ops/master-data/versions');
    expect(within(nav()).getByRole('link', { name: 'Master data' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav()).getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBeNull();
  });

  // SAFETY: mutation check: removed the operator identity block in AppShell -> this test failed
  it('shows only the signed-in operator, above Sign out, under the avatar and not in the sidebar', async () => {
    show();
    expect(nav().textContent).not.toMatch(/Pia Platform|example\.com|Sign out/);
    const text = (await account()).textContent ?? '';
    expect(text).toContain('Pia Platform');
    expect(text).toContain('pia.platform@example.com');
    expect(text.indexOf('pia.platform@example.com')).toBeLessThan(text.indexOf('Sign out'));
  });

  it('has the search box only for a role that may find something (AIV-P5-063)', () => {
    show('/ops', false, ALL, null, true);
    expect(screen.getByRole('searchbox', { name: 'Search workspaces and requests' })).toBeTruthy();
  });

  // AIV-P5-063: on a phone the opened menu would otherwise cover the page the result leads to.
  it('closes the opened menu when a search result is chosen', async () => {
    show('/ops', false, ALL, null, true);
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    await userEvent.type(screen.getByRole('searchbox'), 'gulf');
    await userEvent.click(await screen.findByRole('option'));
    expect(screen.getByRole('button', { name: 'Open menu' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('has no workspace switcher, search without it or recruiter links, and a labelled Menu button for a phone', () => {
    show();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByText('Synthetic demo data')).toBeNull();
    expect(screen.queryByRole('link', { name: /My desk|Jobs|Settings/ })).toBeNull();
    const menu = screen.getByRole('button', { name: 'Open menu' });
    expect(menu.textContent).toBe('Menu');
    expect(menu.getAttribute('aria-controls')).toBe(nav().id);
  });

  // SAFETY: mutation check: removed `|| e.defaultPrevented` from AppShell's Escape handler -> this test failed
  it('Escape closes the account panel alone, focus back on the avatar, and the opened menu stays', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    await account();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Your account/ }));
    expect(screen.getByRole('button', { name: 'Close menu' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('Sign out calls the sign-out action', async () => {
    show();
    await userEvent.click(within(await account()).getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledOnce();
  });
});

const again = (rerender: ReturnType<typeof show>['rerender'], path: string) => {
  pathname = path;
  rerender(
    <IntlProvider {...intl}>
      <OpsShellClient
        operator={{ name: 'Pia Platform', email: 'pia.platform@example.com' }}
        billing={false}
        sections={ALL}
        theme="light"
        supportOpen={null}
        canSearch={false}
      >
        <p>Page</p>
      </OpsShellClient>
    </IntlProvider>,
  );
};

/** Scrolled 400 px on /ops/audit, away, and Back while its skeleton is shorter than the page (AIV-P1-765). */
const backToSkeleton = () => {
  window.history.replaceState(null, '', '/ops/audit');
  const { rerender } = show('/ops/audit');
  const area = document.querySelector('[data-page-scroll]') as HTMLElement;
  // jsdom does not limit scrollTop to the content's height: the limit is set here, as the browser would.
  let height = 1000;
  area.scrollTo = ((_x: number, top: number) => {
    area.scrollTop = Math.min(top, height);
    area.dispatchEvent(new Event('scroll'));
  }) as Element['scrollTo'];
  area.scrollTo(0, 400);
  window.history.pushState(null, '', '/ops/workspaces');
  again(rerender, '/ops/workspaces');
  height = 100;
  window.history.replaceState(null, '', '/ops/audit');
  window.dispatchEvent(new PopStateEvent('popstate'));
  again(rerender, '/ops/audit');
  expect(area.scrollTop).toBe(100);
  const draw = async () => {
    height = 1000;
    screen.getByRole('main').append(document.createElement('table'));
    await new Promise((done) => setTimeout(done));
  };
  return { area, rerender, draw };
};

// AIV-P1-760: from 1024 px the window never scrolls; the page scrolls in its own area (styles.css `data-page-scroll`).
describe('the page frame', () => {
  it('puts the page in the one scrolling area, beside the top bar and the menu, never inside them', () => {
    show();
    const area = document.querySelector('[data-page-scroll]');
    const page = screen.getByRole('main');
    expect(area?.contains(page)).toBe(true);
    expect(page.hasAttribute('data-page-shell')).toBe(true);
    // AIV-P1-763: the console's pages take the whole width, with the smaller header.
    expect(page.hasAttribute('data-compact')).toBe(true);
    expect(page.className).not.toContain('max-w-page');
    expect(area?.contains(nav())).toBe(false);
    expect(area?.contains(screen.getByRole('banner'))).toBe(false);
    // Below 1024 px the area has no class of its own that would make it scroll: the rule is one media query in styles.css.
    expect(area?.className).toBe('lg:ms-(--shell-rail) print:ms-0');
  });

  it('starts a new page at its top, and leaves a link to a place in the page (#clients) to the browser', () => {
    const { rerender } = show('/ops');
    const area = document.querySelector('[data-page-scroll]') as HTMLElement;
    const scrollTo = vi.fn();
    area.scrollTo = scrollTo;
    pathname = '/ops/workspaces';
    rerender(
      <IntlProvider {...intl}>
        <OpsShellClient
          operator={{ name: 'Pia Platform', email: 'pia.platform@example.com' }}
          billing={false}
          sections={ALL}
          theme="light"
          supportOpen={null}
          canSearch={false}
        >
          <p>Page</p>
        </OpsShellClient>
      </IntlProvider>,
    );
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
    // The page takes the focus, so PageDown and Space scroll it without a click first.
    expect(document.activeElement).toBe(screen.getByRole('main'));
    window.location.hash = '#clients';
    pathname = '/ops/audit';
    rerender(
      <IntlProvider {...intl}>
        <OpsShellClient
          operator={{ name: 'Pia Platform', email: 'pia.platform@example.com' }}
          billing={false}
          sections={ALL}
          theme="light"
          supportOpen={null}
          canSearch={false}
        >
          <p>Page</p>
        </OpsShellClient>
      </IntlProvider>,
    );
    expect(scrollTo).toHaveBeenCalledOnce();
    window.location.hash = '';
  });

  // AIV-P1-496: Back from a profile keeps your place. The browser restores only a window, and the window no longer scrolls.
  it('Back puts the area back where that page was scrolled; a page opened new starts at its top', () => {
    window.history.replaceState(null, '', '/ops/audit');
    const { rerender } = show('/ops/audit');
    const area = document.querySelector('[data-page-scroll]') as HTMLElement;
    const scrollTo = vi.fn();
    area.scrollTo = scrollTo;
    area.scrollTop = 400;
    area.dispatchEvent(new Event('scroll'));
    window.history.pushState(null, '', '/ops/workspaces');
    again(rerender, '/ops/workspaces');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    // Back: the address is the first page's again before it is drawn.
    window.history.replaceState(null, '', '/ops/audit');
    window.dispatchEvent(new PopStateEvent('popstate'));
    again(rerender, '/ops/audit');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 400);
    window.history.replaceState(null, '', '/');
  });

  it('Back keeps the place when the loading skeleton shows first (AIV-P1-765)', async () => {
    const { area, draw } = backToSkeleton();
    await draw();
    expect(area.scrollTop).toBe(400);
    window.history.replaceState(null, '', '/');
  });

  it('a person who scrolls while the skeleton shows keeps their own place', async () => {
    const { area, draw } = backToSkeleton();
    fireEvent.wheel(area);
    area.scrollTo(0, 40);
    await draw();
    expect(area.scrollTop).toBe(40);
    window.history.replaceState(null, '', '/');
  });

  it('leaving before the content is drawn keeps the place for the next Back', async () => {
    const { area, rerender } = backToSkeleton();
    window.history.pushState(null, '', '/ops/approvals');
    again(rerender, '/ops/approvals');
    const scrollTo = vi.fn();
    area.scrollTo = scrollTo;
    window.history.replaceState(null, '', '/ops/audit');
    window.dispatchEvent(new PopStateEvent('popstate'));
    again(rerender, '/ops/audit');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 400);
    window.history.replaceState(null, '', '/');
  });

  it('does not take the focus from a dialog that holds it outside the page', () => {
    const { rerender } = show('/ops');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const inside = document.createElement('button');
    dialog.append(inside);
    document.body.append(dialog);
    inside.focus();
    again(rerender, '/ops/workspaces');
    expect(document.activeElement).toBe(inside);
    dialog.remove();
  });

  it('a Back that stays on the page (a # link, another ?page) leaves nothing behind: the next page opens at its top', () => {
    window.history.replaceState(null, '', '/ops/audit');
    const { rerender } = show('/ops/audit');
    const area = document.querySelector('[data-page-scroll]') as HTMLElement;
    const scrollTo = vi.fn();
    area.scrollTo = scrollTo;
    area.scrollTop = 400;
    area.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.history.pushState(null, '', '/ops/workspaces');
    again(rerender, '/ops/workspaces');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    window.history.replaceState(null, '', '/');
  });

  it('Back, then Forward before the other page is drawn, leaves nothing behind: the next page opens at its top', () => {
    window.history.replaceState(null, '', '/ops/audit');
    const { rerender } = show('/ops/audit');
    const area = document.querySelector('[data-page-scroll]') as HTMLElement;
    const scrollTo = vi.fn();
    area.scrollTo = scrollTo;
    area.scrollTop = 400;
    area.dispatchEvent(new Event('scroll'));
    window.history.pushState(null, '', '/ops/workspaces');
    again(rerender, '/ops/workspaces');
    window.history.replaceState(null, '', '/ops/audit');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.history.replaceState(null, '', '/ops/workspaces');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.history.pushState(null, '', '/ops/approvals');
    again(rerender, '/ops/approvals');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    window.history.replaceState(null, '', '/');
  });

  it('Back restores the place after a filter or tick rewrote the query without a scroll (AIV-P1-496)', () => {
    window.history.replaceState(null, '', '/ops/audit');
    const { rerender } = show('/ops/audit');
    const area = document.querySelector('[data-page-scroll]') as HTMLElement;
    const scrollTo = vi.fn();
    area.scrollTo = scrollTo;
    area.scrollTop = 250;
    area.dispatchEvent(new Event('scroll'));
    window.history.replaceState(null, '', '/ops/audit?action=approved');
    window.history.pushState(null, '', '/ops/workspaces');
    again(rerender, '/ops/workspaces');
    window.history.replaceState(null, '', '/ops/audit?action=approved');
    window.dispatchEvent(new PopStateEvent('popstate'));
    again(rerender, '/ops/audit');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 250);
    window.history.replaceState(null, '', '/');
  });

  it('on the first page scrolls nothing, and takes the focus only when nobody has it', () => {
    const scrollTo = vi.fn();
    const own = Element.prototype.scrollTo;
    Element.prototype.scrollTo = scrollTo;
    show('/ops');
    expect(scrollTo).not.toHaveBeenCalled();
    // PageDown and Space scroll what holds the focus: the page, at once.
    expect(document.activeElement).toBe(screen.getByRole('main'));
    cleanup();
    // Someone already typing in the top bar while the page hydrates keeps the focus.
    const typing = document.createElement('input');
    document.body.append(typing);
    typing.focus();
    show('/ops');
    expect(document.activeElement).toBe(typing);
    expect(scrollTo).not.toHaveBeenCalled();
    typing.remove();
    Element.prototype.scrollTo = own;
  });
});
