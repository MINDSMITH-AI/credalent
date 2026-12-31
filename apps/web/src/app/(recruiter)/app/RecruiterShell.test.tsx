// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeOrigin } from '@/features/interviews/domain/origin.ts';
import { canOpen, inMenu, navigation } from '@/features/shell/domain/navigation.ts';
import type { Member, SwitcherOption } from '@/features/shell/domain/shell.ts';
import { RecruiterShell } from './RecruiterShell.tsx';

let pathname = '/app';
let fromQuery = '';
const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(fromQuery),
}));
// AIV-P1-049, AIV-P1-162: the search actions, faked; their reads and logging are tested in features/search/services.
const search = vi.fn();
const searchEvidence = vi.fn();
vi.mock('@/features/search/services/searchWorkspace.ts', () => ({
  searchWorkspace: (input: unknown) => search(input),
  searchEvidence: (input: unknown) => searchEvidence(input),
}));
/** One of Sara's evidence results, as the evidence action returns it (AIV-P1-162). */
const saraEvidence = (itemId: string, label: string, excerpt: string, provenance: string) => ({
  itemId,
  name: 'Sara Al Qahtani',
  label,
  excerpt,
  provenance,
  href: `/app/candidates/p1?job=j1#evidence-${itemId}`,
});
const setTheme = vi.fn(async (_theme: string) => {});
vi.mock('@/features/shell/services/theme.ts', () => ({ setTheme: (theme: string) => setTheme(theme) }));
const signOut = vi.fn(async () => {});
vi.mock('@/features/sign-in/services/signOut.ts', () => ({ signOut: () => signOut() }));
// AIV-P2-029: the assistant's actions, faked; the drawer's own behaviour is tested in features/assistant.
vi.mock('@/features/assistant/services/assistant.ts', () => ({
  describeAssistantContext: async () => null,
  askAssistant: async () => ({ status: 'unavailable' }),
  confirmAssistantAction: async () => ({ status: 'not_found' }),
}));
const switchWorkspace = vi.fn(async (_id: string) => {});
vi.mock('@/features/shell/services/switchWorkspace.ts', () => ({
  switchWorkspace: (id: string) => switchWorkspace(id),
}));

beforeEach(() => {
  pathname = '/app';
  fromQuery = '';
  searchEvidence.mockResolvedValue([]);
  // jsdom has no matchMedia; the assistant drawer reads it to sit beside the page (wide) or over it.
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: false,
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const member: Member = {
  name: 'Ada Park',
  initials: 'AP',
  capabilities: ['member', 'recruiter'],
  workspace: { id: 'own', name: 'Nadia Freelance', synthetic: true, status: 'active' },
};
const twoWorkspaces: SwitcherOption[] = [
  { id: 'own', name: 'Nadia Freelance', role: 'admin', current: true },
  { id: 'gulf', name: 'Gulf Talent Partners', role: 'recruiter', current: false },
];
// What the layout passes: no flag is on, so only built sections, and "Team" only for the owner and admins (AIV-P2-208).
const built = (capabilities: Member['capabilities']) =>
  navigation.filter((entry) => canOpen(entry, ['member', 'recruiter'], new Set()) && inMenu(entry, capabilities));

const renderShell = ({
  synthetic = true,
  status = 'active' as Member['workspace']['status'],
  clients = null as { id: string; name: string }[] | null,
  workspaces = null as SwitcherOption[] | null,
  capabilities = member.capabilities,
  secondFactorMissing = false,
  trialEnded = false,
  supportAccess = null as { until: Date; manage: boolean } | null,
} = {}) =>
  render(
    <RecruiterShell
      intl={intl}
      theme="light"
      agentHidden={false}
      member={{ ...member, capabilities, trialEnded, workspace: { ...member.workspace, synthetic, status } }}
      screens={built(capabilities)}
      secondFactorMissing={secondFactorMissing}
      counts={{ inbox: 20, interviews: 5 }}
      clients={clients}
      workspaces={workspaces}
      supportAccess={supportAccess}
    >
      <p>Page body</p>
    </RecruiterShell>,
  );

const sidebar = () => screen.getByRole('navigation', { name: 'Primary' });
const sectionNames = () =>
  within(sidebar())
    .getAllByRole('link')
    .map((link) => link.textContent);

describe('Scenario: The sidebar keeps the section a scorecard was opened from (AIV-P1-710)', () => {
  const ID = '0190d4a2-0000-7000-9000-000000000060';
  it.each([
    ['Jobs', encodeOrigin({ kind: 'job', jobId: ID }), ''],
    ['Jobs', encodeOrigin({ kind: 'job', jobId: ID }), '/live'],
    ['Candidates', encodeOrigin({ kind: 'candidate', personId: ID }), ''],
    ['Interviews 5', 'https://evil.example', ''],
  ])('lights %s', (section, from, live) => {
    pathname = `/app/interviews/${ID}${live}`;
    fromQuery = `from=${from}`;
    renderShell();
    expect([...sidebar().querySelectorAll('[aria-current="page"]')].map((a) => a.textContent)).toEqual([section]);
  });
});

describe('Recruiter app shell', () => {
  // SAFETY: mutation check: aria-current compared against undefined -> this test failed
  it("Scenario: The sidebar shows the artboard's sections, and a count only where one is supplied (AIV-P2-002, AIV-P1-021)", () => {
    renderShell();
    expect(sectionNames()).toEqual([
      'Credalent',
      'My desk',
      'Inbox 20',
      'Jobs',
      'Interviews 5',
      'Candidates',
      'Decision packs',
      'Value dashboard',
      'Help and support',
      'Settings',
    ]);
    expect(within(sidebar()).getByRole('link', { name: 'My desk' }).getAttribute('aria-current')).toBe('page');
    expect(sidebar().querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    // The Main artboard draws the Credalent mark beside the wordmark (AIV-P0-035).
    expect(
      within(sidebar()).getByRole('link', { name: 'Credalent' }).querySelector('img')?.getAttribute('src'),
    ).toContain('credalent-mark');
    // Owner decision (20 Nov 2026): the recruiter app never links out to the website.
    expect(screen.queryByRole('link', { name: /website/i })).toBeNull();
    expect(document.querySelector('a[href="/"]')).toBeNull();
  });

  // AIV-P1-480 "The sidebar shows the lock" and "With a second factor there is no lock".
  // SAFETY: mutation check: showed the lock whatever secondFactorMissing said -> the no-lock case failed
  it('Scenario: Settings shows a lock and says it needs a second factor only while one is missing', () => {
    renderShell({ secondFactorMissing: true });
    const locked = within(sidebar()).getByRole('link', { name: 'Settings: needs a second factor' });
    expect(locked.getAttribute('title')).toBe('Settings: needs a second factor');
    expect(locked.getAttribute('href')).toBe('/app/settings');
    expect(locked.querySelectorAll('svg')).toHaveLength(2);
    cleanup();
    renderShell();
    const open = within(sidebar()).getByRole('link', { name: 'Settings' });
    expect(open.querySelectorAll('svg')).toHaveLength(1);
    expect(open.getAttribute('title')).toBeNull();
  });

  // AIV-P2-208 (R-Team artboard): "Team" follows the value dashboard, for the owner and admins only.
  // SAFETY: mutation check: inMenu answered true for every member -> this test failed (a recruiter saw "Team")
  it('Scenario: "Team" is in the sidebar of an owner or admin, with the Settings lock, and not of a recruiter', () => {
    renderShell({ capabilities: ['member', 'recruiter', 'admin'], secondFactorMissing: true });
    expect(sectionNames().slice(7, 9)).toEqual(['Value dashboard', 'Team']);
    const team = within(sidebar()).getByRole('link', { name: 'Team: needs a second factor' });
    expect(team.getAttribute('href')).toBe('/app/settings/members');
    expect(team.querySelectorAll('svg')).toHaveLength(2);
    cleanup();
    renderShell({ capabilities: ['member', 'recruiter', 'admin'] });
    expect(within(sidebar()).getByRole('link', { name: 'Team' }).querySelectorAll('svg')).toHaveLength(1);
    cleanup();
    renderShell();
    expect(sectionNames()).not.toContain('Team');
  });

  // AIV-P1-166: each section, Settings and Sign out carry the Main artboard's decorative 18 px icon, one each.
  it('Scenario: Each section shows its artboard icon beside its name, decorative and in ink', () => {
    renderShell();
    const items = [
      ...within(sidebar())
        .getAllByRole('link')
        .filter((link) => link.textContent !== 'Credalent'),
      within(sidebar()).getByRole('button', { name: 'Sign out' }),
    ];
    expect(items).toHaveLength(10);
    for (const item of items) {
      const icons = item.querySelectorAll('svg');
      expect(icons, item.textContent ?? '').toHaveLength(1);
      const svg = icons[0];
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg?.getAttribute('stroke')).toBe('currentColor');
      expect(svg?.getAttribute('stroke-width')).toBe('1.75');
      expect(svg?.getAttribute('stroke-linecap')).toBe('round');
      expect(svg?.getAttribute('stroke-linejoin')).toBe('round');
      expect(svg?.querySelector('title')).toBeNull();
      // The icon comes before the visible name, which stays the accessible name.
      expect(item.firstElementChild).toBe(svg);
    }
    // No icon is drawn without its section.
    expect(sidebar().querySelectorAll('svg')).toHaveLength(items.length);
  });

  // AIV-P1-165 "Agencies have a Clients entry": each client links to Jobs filtered by its opaque id, never its name.
  it('Scenario: an agency sidebar lists its clients; an in-house team has no Clients entry', () => {
    renderShell({
      clients: [
        { id: '0190d4a2-0000-7000-9000-00000000c001', name: 'Dune Logistics' },
        { id: '0190d4a2-0000-7000-9000-00000000c002', name: 'Falcon Pay' },
      ],
    });
    expect(sectionNames()).toEqual([
      'Credalent',
      'My desk',
      'Inbox 20',
      'Jobs',
      'Interviews 5',
      'Candidates',
      'Decision packs',
      'Value dashboard',
      'Help and support',
      'Clients',
      'Dune Logistics',
      'Falcon Pay',
      'Settings',
    ]);
    expect(within(sidebar()).getByRole('link', { name: 'Falcon Pay' }).getAttribute('href')).toBe(
      '/app/jobs?client=0190d4a2-0000-7000-9000-00000000c002',
    );
    // The artboard draws no icon for Clients or a client (AIV-P1-166 deviation).
    expect(within(sidebar()).getByRole('link', { name: 'Clients' }).querySelector('svg')).toBeNull();
    expect(within(sidebar()).getByRole('link', { name: 'Falcon Pay' }).querySelector('svg')).toBeNull();
    cleanup();
    renderShell();
    expect(within(sidebar()).queryByRole('link', { name: 'Clients' })).toBeNull();
  });

  // Scenario: Sign out (the cookie and the redirect are proven end to end in tests/e2e/src/sign-in.spec.ts).
  it('Sign out in the sidebar calls the sign-out action', async () => {
    renderShell();
    await userEvent.click(within(sidebar()).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  });

  it('marks the section of a nested page as current', () => {
    pathname = '/app/jobs/42/pack';
    renderShell();
    expect(within(sidebar()).getByRole('link', { name: 'Jobs' }).getAttribute('aria-current')).toBe('page');
    expect(within(sidebar()).getByRole('link', { name: 'My desk' }).getAttribute('aria-current')).toBeNull();
  });

  // SAFETY: mutation check: rendered the badge without the synthetic check -> this test failed
  it('Scenario: The synthetic data badge is always visible on demo data', () => {
    renderShell();
    expect(within(screen.getByRole('banner')).getByText('Synthetic demo data')).toBeTruthy();
    cleanup();
    renderShell({ synthetic: false });
    expect(screen.queryByText('Synthetic demo data')).toBeNull();
  });

  it('AIV-P1-763: only the operator console is compact', () => {
    renderShell();
    expect(screen.getByRole('main').hasAttribute('data-compact')).toBe(false);
    expect(screen.getByRole('main').className).toContain('max-w-page');
    expect(screen.getByText('Page body')).toBeTruthy();
  });

  it('AIV-P5-057: a trial that ended is told with an icon and words, with no link and no lock', () => {
    const notice = 'Your trial has ended. Contact Credalent.';
    renderShell({ trialEnded: true });
    const note = within(screen.getByRole('main')).getByText(notice).parentElement;
    expect(note?.querySelector('svg')).not.toBeNull();
    expect(note?.querySelector('a, button')).toBeNull();
    expect(screen.getByText('Page body')).toBeTruthy();
    cleanup();
    renderShell();
    expect(screen.queryByText(notice)).toBeNull();
  });

  it('Scenario: the top bar has the search and, for admins and recruiters, "Ask Credalent" (AIV-P2-029)', () => {
    renderShell();
    expect(
      screen.getByRole('button', { name: 'Search jobs, candidates and evidence' }).getAttribute('aria-keyshortcuts'),
    ).toBe('/ Meta+K Control+K');
    expect(screen.getByRole('button', { name: 'Search jobs, candidates and evidence' }).textContent).toContain(
      '/ or ⌘K',
    );
    expect(screen.getByRole('button', { name: 'Ask Credalent' })).toBeTruthy();
  });

  it('a hiring owner or interviewer has no "Ask Credalent" (the server refuses them too)', () => {
    renderShell({ capabilities: ['member'] });
    expect(screen.queryByRole('button', { name: /^Ask/ })).toBeNull();
  });

  // AIV-P1-049, synthetic cast only.
  it('Scenario: Find a candidate, from "/", and No results', async () => {
    search.mockImplementation(async ({ query }: { query: string }) =>
      query === 'Sara'
        ? {
            jobs: [],
            candidates: [
              { personId: 'p1', name: 'Sara Al Qahtani', job: 'Senior AI Engineer', href: '/app/candidates/p1?job=j1' },
            ],
          }
        : { jobs: [], candidates: [] },
    );
    renderShell();
    await userEvent.keyboard('/');
    const box = await screen.findByRole('searchbox', { name: 'Search jobs, candidates and evidence' });
    // Focus is in the box: the keystrokes go wherever focus is.
    await userEvent.keyboard('Sara');
    expect(box).toHaveProperty('value', 'Sara');
    const dialog = screen.getByRole('dialog', { name: 'Search' });
    expect(
      (await within(dialog).findByRole('link', { name: 'Sara Al Qahtani · Senior AI Engineer' })).getAttribute('href'),
    ).toBe('/app/candidates/p1?job=j1');
    expect(within(dialog).getByRole('heading', { name: 'Candidates' })).toBeTruthy();
    expect(search).toHaveBeenLastCalledWith({ query: 'Sara' });
    await userEvent.clear(box);
    await userEvent.type(box, 'zzzz');
    expect(await within(dialog).findByText('Nothing found for “zzzz”.')).toBeTruthy();
  });

  it('Scenario: Keyboard use: Enter opens the first result', async () => {
    search.mockResolvedValue({
      jobs: [{ id: 'j3', title: 'QA Automation Engineer', href: '/app/jobs/j3' }],
      candidates: [],
    });
    renderShell();
    await userEvent.click(screen.getByRole('button', { name: 'Search jobs, candidates and evidence' }));
    await userEvent.keyboard('QA');
    expect(screen.getByRole('searchbox')).toHaveProperty('value', 'QA');
    await screen.findByRole('link', { name: 'QA Automation Engineer' });
    await userEvent.keyboard('{Enter}');
    expect(push).toHaveBeenCalledWith('/app/jobs/j3');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // AIV-P1-162, synthetic cast only.
  it('Scenario: Find evidence, a claim kept plain, no Evidence group when none is found, and the group when the search fails', async () => {
    search.mockResolvedValue({ jobs: [], candidates: [] });
    searchEvidence.mockImplementation(async ({ query }: { query: string }) =>
      query === 'cost harness'
        ? [
            saraEvidence('i1', 'llm-eval-harness', 'Halved the cost of each run.', 'corroborated'),
            saraEvidence('i2', 'CV', 'Reduced cost per request by 40%.', 'claim'),
          ]
        : query === 'harness kubernetes'
          ? []
          : null,
    );
    renderShell();
    await userEvent.keyboard('/');
    const box = await screen.findByRole('searchbox', { name: 'Search jobs, candidates and evidence' });
    await userEvent.keyboard('cost harness');
    const dialog = screen.getByRole('dialog', { name: 'Search' });
    const backed = await within(dialog).findByRole('link', { name: /llm-eval-harness/ });
    expect(backed.getAttribute('href')).toBe('/app/candidates/p1?job=j1#evidence-i1');
    // The highlighter marks the query's words in the excerpt, never in the name; the source is named once, under it.
    expect([...backed.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['matches your search cost']);
    expect(backed.textContent?.match(/llm-eval-harness/g)).toHaveLength(1);
    const claim = within(dialog).getByRole('link', { name: /Reduced cost per request/ });
    expect(claim.textContent).toContain('Claim, not yet shown in work');
    // SAFETY: mutation check: dropped the claim check in evidenceMarks -> this test failed (a mark on the claim)
    expect(claim.querySelectorAll('mark')).toHaveLength(0);
    expect(within(dialog).getByText('2 results')).toBeTruthy();
    await userEvent.clear(box);
    await userEvent.type(box, 'harness kubernetes');
    expect(await within(dialog).findByText('Nothing found for “harness kubernetes”.')).toBeTruthy();
    expect(within(dialog).queryByRole('heading', { name: 'Evidence' })).toBeNull();
    await userEvent.clear(box);
    await userEvent.type(box, 'Sara');
    expect(await within(dialog).findByText('Evidence search is unavailable right now.')).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Evidence' })).toBeTruthy();
  });

  it('Scenario Outline: Jobs and candidates show before evidence search answers', async () => {
    search.mockResolvedValue({
      jobs: [],
      candidates: [
        { personId: 'p1', name: 'Sara Al Qahtani', job: 'Senior AI Engineer', href: '/app/candidates/p1?job=j1' },
      ],
    });
    searchEvidence.mockReturnValue(new Promise(() => {})); // it never answers
    renderShell();
    await userEvent.keyboard('/');
    await screen.findByRole('searchbox', { name: 'Search jobs, candidates and evidence' });
    await userEvent.keyboard('Sara');
    const dialog = screen.getByRole('dialog', { name: 'Search' });
    expect(await within(dialog).findByRole('link', { name: 'Sara Al Qahtani · Senior AI Engineer' })).toBeTruthy();
  });

  it('Scenario: Keyboard users can skip the navigation: main is the root layout skip link target', async () => {
    renderShell();
    const main = screen.getByRole('main');
    // The skip link is in the root layout (AIV-P1-346); tabIndex -1 is what makes <main> focusable for its fragment.
    expect(main.id).toBe('content');
    expect(main.tabIndex).toBe(-1);
    expect(main.textContent).toBe('Page body');
  });

  // SAFETY: mutation check: nav always "flex" -> this test failed
  it('Scenario: Narrow screens collapse the sidebar', async () => {
    renderShell();
    const menu = screen.getByRole('button', { name: 'Open menu' });
    // jsdom has no layout: assert the classes that hide the nav under lg (1024px) and the button above it.
    expect(menu.className).toContain('lg:hidden');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(menu.getAttribute('aria-controls')).toBe(sidebar().id);
    expect(sidebar().className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(sidebar().className).toContain('lg:flex');
    await userEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(menu.getAttribute('aria-label')).toBe('Close menu');
    expect(sidebar().className).not.toMatch(/(^|\s)hidden(\s|$)/);
    await userEvent.click(within(sidebar()).getByRole('link', { name: 'Jobs' }));
    expect(screen.getByRole('button', { name: 'Open menu' })).toBeTruthy();
  });

  // SAFETY: mutation check: removed the focus effect -> this test failed; removed the Escape handler -> this test failed
  it('the opened menu takes focus, and Escape closes it with focus back on the menu button', async () => {
    renderShell();
    const menu = screen.getByRole('button', { name: 'Open menu' });
    await userEvent.click(menu);
    expect(document.activeElement).toBe(within(sidebar()).getByRole('link', { name: 'My desk' }));
    await userEvent.keyboard('{Escape}');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);
  });

  // SAFETY: mutation check: removed the Tab wrap in AppShell -> this test failed (focus left the menu for the page)
  it('Tab stays inside the opened menu: after the last control it returns to the menu button, and back', async () => {
    // jsdom has no layout, so every element reads as hidden; say they are all drawn.
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
    renderShell();
    const menu = screen.getByRole('button', { name: 'Open menu' });
    await userEvent.click(menu);
    const signOutButton = within(sidebar()).getByRole('button', { name: 'Sign out' });
    signOutButton.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(menu);
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(signOutButton);
    // Focus left on the page behind the open menu is sent back in: Tab to the first stop, Shift+Tab to the last.
    const outside = document.body.appendChild(document.createElement('button'));
    outside.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('banner').querySelector('a[href], button:not([disabled])'));
    outside.focus();
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(signOutButton);
    outside.remove();
    vi.restoreAllMocks();
  });

  it('switches the theme on <html> at once and stores it in the cookie', async () => {
    renderShell();
    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(setTheme).toHaveBeenCalledWith('dark');
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeTruthy();
  });

  // SAFETY: mutation check: dropped the .catch revert in onToggleTheme -> this test failed
  it('puts the theme back when saving it fails', async () => {
    setTheme.mockRejectedValueOnce(new Error('offline'));
    renderShell();
    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    await waitFor(() => expect(document.documentElement.dataset['theme']).toBe('light'));
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeTruthy();
  });

  it('has the landmarks: banner, named navigation and main', () => {
    renderShell();
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(sidebar()).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByText('Your account, signed in as Ada Park')).toBeTruthy();
  });

  it('draws the account avatar as initials only, linked to the account page', () => {
    renderShell();
    const link = screen.getByRole('link', { name: 'Your account, signed in as Ada Park' });
    expect(link.getAttribute('href')).toBe('/app/account');
    expect(link.textContent).toBe('APYour account, signed in as Ada Park');
  });

  // AIV-P1-055
  it('Scenario: One workspace, no switcher: the top bar shows its name only', () => {
    renderShell();
    expect(within(screen.getByRole('banner')).getByText('Nadia Freelance')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Switch workspace/ })).toBeNull();
  });

  it('Scenario: The switcher lists my workspaces with their role, the current one marked in words', async () => {
    renderShell({ workspaces: twoWorkspaces });
    await userEvent.click(screen.getByRole('button', { name: 'Switch workspace: Nadia Freelance' }));
    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.getAttribute('aria-label') ?? item.textContent)).toEqual([
      'Nadia Freelance · Workspace admin, current workspace',
      'Gulf Talent Partners · Recruiter',
    ]);
  });

  // SAFETY: mutation check: removed the switchWorkspace call from onSelect -> this test failed
  it('Scenario: The switcher works from the keyboard, and Escape returns focus to the button', async () => {
    renderShell({ workspaces: twoWorkspaces });
    const button = screen.getByRole('button', { name: 'Switch workspace: Nadia Freelance' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);

    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{Enter}');
    expect(switchWorkspace).toHaveBeenCalledWith('gulf');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  // AIV-P5-060: every member is told while support is allowed in; only an admin gets the way to stop it.
  it('Scenario: The support access banner says until when, and what support may look at', () => {
    const until = new Date('2026-11-22T05:20:00Z');
    renderShell({ supportAccess: { until, manage: true } });
    expect(document.querySelector('#content')?.textContent).toMatch(
      /look at this workspace’s setup until 22 November 2026 09:20 Gulf time\./,
    );
    expect(screen.getByRole('link', { name: 'Manage' }).getAttribute('href')).toBe('/app/settings/support-access');
    cleanup();
    renderShell({ supportAccess: { until, manage: false } });
    expect(document.querySelector('#content')?.textContent).toContain('look at this workspace’s setup');
    expect(screen.queryByRole('link', { name: 'Manage' })).toBeNull();
    cleanup();
    renderShell();
    expect(document.querySelector('#content')?.textContent).not.toContain('look at this workspace’s setup');
  });

  it('Scenario: The support access banner goes when the grant runs out, without a reload', () => {
    vi.useFakeTimers({ now: new Date('2026-11-22T05:19:59Z') });
    renderShell({ supportAccess: { until: new Date('2026-11-22T05:20:00Z'), manage: true } });
    expect(screen.getByRole('link', { name: 'Manage' })).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.queryByRole('link', { name: 'Manage' })).toBeNull();
    vi.useRealTimers();
  });
});

// AIV-P1-778: Groups lights Team, which a group's leader who is not an admin has no entry for.
describe('the lit entry on Groups', () => {
  it.each([
    ['a recruiter', ['member', 'recruiter'], 'Settings'],
    ['an admin', ['member', 'recruiter', 'admin'], 'Team'],
  ] as const)('%s reads %s', (_who, capabilities, name) => {
    pathname = '/app/settings/groups';
    renderShell({ capabilities: [...capabilities] });
    const current = screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual([name]);
  });
});
