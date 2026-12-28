// Deviation from the Main artboard: no "Credalent website" link in the sidebar footer (owner decision, 20 Nov 2026).
// Deviation (AIV-P1-165): an agency's sidebar adds "Clients" under the sections, each client linking to its jobs.
// Deviation (AIV-P1-166): "Clients" and its client links carry no icon; the artboard draws none for them.
// Deviation (AIV-P1-228): the avatar is a link to the member's account page (connected apps), drawn as before but
// 44 px on touch (DESIGN.md target size); initials only, no visible label (owner, 15 Dec 2026).
// AIV-P1-358: under 768 px the top bar is one row of at most 56 px: "Menu", the logo, a search icon button and the
// avatar. The workspace, "Synthetic demo data", theme and assistant controls open under it with the menu, so nothing
// loses reachability; from 768 px up the bar is as before. Nothing here is recruiter-only: a later operator console is
// composed through this frame with its own screens, search and assistant.
// AIV-P1-335: the operator console is composed through this same frame: `operator` replaces the recruiter sections with
// its own, and `member` and `assistant` are left out (no workspace). Its `search` is the console's own (AIV-P5-063),
// which under 768 px opens with the menu, on a row of its own. Its menu is the groups of
// A-Notify.dc.html (AIV-P2-221). Deviations: pages that are not built are not listed (System health, Team, Privacy
// requests, Competency library, Subscriptions, Payments, Invoices), so Subscription is neither grey nor marked "Later";
// it shows only while the pilot is off. "Features" reads "Feature master", its page's name; Approvals is an extra item;
// the support count is plain text, as the recruiter's counts. No "Operator console" label in the bar; its bell
// is the operator's own (AIV-P2-230; its deviations are in OperatorBell.tsx).
// Deviation (owner, 27 Dec 2026): the operator's menu items are 36 px with a mouse (44 px on touch) with no gap between
// them, and its groups are in the order of `OPS_NAV_GROUPS`, not the artboards' (44 px; Subscription last).
// Deviation (AIV-P1-462): the sidebar's top padding is 12 px from 1024 px, not the artboard's 16 px, so its logo row
// shares the 64 px top bar's centre line (the operator console's sidebar too).
// Deviation (owner, 19 Dec 2026): Interviews follows Jobs, where the artboards put Candidates first.
// AIV-P2-180: the bell (R-Bell) sits beside the avatar, so it stays in the bar on a phone. Under 640 px the bar shows
// the logo mark only (the word stays for screen readers): with it, the bell pushes the avatar to a second row.
// Deviation (owner, 27 Dec 2026): the operator's name, email and "Sign out" open under the avatar in the top bar, not
// at the foot of the sidebar as the operator artboards draw them; the sidebar's logo stays put while its links scroll.
// Section counts only where a contract supplies a real one (AGENTS.md 1.7, AIV-P1-094): Inbox (AIV-P1-021), Interviews
// (AIV-P2-002).
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Clock } from 'lucide-react';
import { Avatar, Button, Chip, IconButton, Logo, Note, PageContainer, Popover } from '@credalent/ui';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Route } from 'next';
import type { NavigationEntry, ScreenId } from '../domain/navigation.ts';
import type { Member, SwitcherOption, Theme } from '../domain/shell.ts';
import { WorkspaceSwitcher } from './WorkspaceSwitcher.tsx';

/** The operator console's navigation and identity (AIV-P1-335): its sections replace the recruiter ones. */
export type OperatorFrame = {
  /** Where the logo links, and the lockup's suffix ("Operations"). */
  home: Route;
  title: string;
  /** The navigation landmark's name. */
  navLabel: string;
  /** `icon` is the inside of a 24 px, 1.75 stroke svg. */
  groups: readonly {
    id: string;
    label: string;
    items: readonly { id: string; href: Route; label: string; icon: ReactNode; count?: number | undefined }[];
  }[];
  activeId: string | undefined;
  /** The signed-in operator's own name and email only: the list of operators is never shown (ADR-012 point 1). */
  who: { name: string; email: string; initials: string };
};

export type AppShellProps = {
  /** The signed-in member; absent for the operator console, which has no workspace. */
  member?: Member | undefined;
  operator?: OperatorFrame | undefined;
  /** The map entries this member may open. */
  screens: readonly NavigationEntry[];
  /** A section's count beside its name: Interviews is the member's ongoing interviews. None, or zero, shows no count. */
  counts: Partial<Record<ScreenId, number>>;
  /** Of the Interviews count, the scorecards due: the badge's accessible name reads "3 interviews, 1 scorecard due". */
  interviewsDue?: number | undefined;
  /** An admin's session has no second factor: the entries marked `lock: 'secondFactor'` show a lock (AIV-P1-480). */
  secondFactorMissing?: boolean | undefined;
  /** An agency's clients, each a link to its jobs (AIV-P1-165); null or absent for an in-house team: no Clients entry. */
  clients?: readonly { id: string; name: string }[] | null;
  /** The member's workspaces for the top bar's switcher (AIV-P1-055); null with one: only its name shows. */
  workspaces: readonly SwitcherOption[] | null;
  onSwitchWorkspace: (workspaceId: string) => void;
  activeId: ScreenId | undefined;
  navOpen: boolean;
  onToggleNav: () => void;
  onCloseNav: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  /** Support access in force (AIV-P5-060): every member is told until when; admins get "Manage". */
  supportAccess?: { until: Date; manage: boolean } | null;
  /** The server action that ends the session and lands on the sign-in page. */
  signOutAction: () => Promise<void>;
  /** The top-bar search (AIV-P1-049), composed by the app. */
  search: ReactNode;
  /** The top bar's notifications bell (AIV-P2-180), composed by the app; the operator console has its own (AIV-P2-230). */
  bell?: ReactNode;
  /** The top bar's "Ask Credalent" and its drawer (AIV-P2-029), composed by the app; null for a member who may not ask. */
  assistant?: ReactNode;
  children: ReactNode;
};

const navItem =
  'flex items-center gap-3 rounded-control px-3 font-normal text-text-2 pointer-coarse:min-h-11 ' +
  'transition-colors duration-motion ease-case motion-reduce:transition-none hover:bg-surface-subtle hover:text-text aria-[current=page]:font-bold';
const navLink = `${navItem} h-11 aria-[current=page]:bg-action aria-[current=page]:text-on-action`;
// AIV-P2-221: the operator artboards mark the current page with the subtle brand tint. 36 px with a mouse, 44 px on
// touch: the console's menu is long and grows (owner, 27 Dec 2026; AGENTS.md section 4 names the exception).
// oxlint-disable-next-line credalent/ui-scale -- the one named 36 px exception outside a dense table (AIV-P1-762)
const operatorHeight = 'h-11 pointer-fine:h-9';
const operatorLink = `${navItem} ${operatorHeight} aria-[current=page]:bg-brand-subtle aria-[current=page]:text-brand-text`;

const icon = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, 'aria-hidden': true };

// The Main artboard's 18 px section icons (AIV-P1-166), paths copied from Main.dc.html.
const navIcon = { ...icon, strokeLinecap: 'round', strokeLinejoin: 'round', className: 'size-4.5 shrink-0' } as const;
const lockIcon = (
  <svg {...navIcon} className="ms-auto size-4 shrink-0">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);
const sectionIcons: Record<Exclude<ScreenId, 'account' | 'notifications'>, ReactNode> = {
  desk: (
    <>
      <path d="M4 6h16M4 12h9M4 18h6" />
      <path d="m15 17 2.5 2.5L22 15" />
    </>
  ),
  inbox: (
    <>
      <path d="M3 13h5l1.5 3h5L16 13h5" />
      <path d="M5 5h14l2 8v6H3v-6z" />
    </>
  ),
  jobs: (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
    </>
  ),
  candidates: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3 3 0 0 1 0 5.6M17.5 14.8c2.1.6 3.5 2.4 3.5 5.2" />
    </>
  ),
  interviews: (
    <>
      <path d="M4 5h16v11H9l-5 4z" />
      <path d="M8 9h8M8 12h5" />
    </>
  ),
  packs: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V2.5h6V4M9 12l2 2 4-4" />
    </>
  ),
  value: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  team: (
    <>
      <circle cx="8" cy="8" r="3.5" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M2 20a6 6 0 0 1 12 0M15 14.5a5 5 0 0 1 7 4.5" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
      <path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
};

export function AppShell({
  member,
  screens,
  secondFactorMissing = false,
  counts,
  interviewsDue,
  clients,
  workspaces,
  operator,
  onSwitchWorkspace,
  activeId,
  navOpen,
  onToggleNav,
  onCloseNav,
  theme,
  onToggleTheme,
  signOutAction,
  search,
  assistant,
  bell,
  supportAccess,
  children,
}: AppShellProps) {
  const t = useTranslations('shell');
  const zone = zoneLabel(useTimeZone());
  const navId = useId();
  // The banner goes when the grant runs out, without a reload.
  // shortcut: a member sees a new banner only on their next full load; poll it (usePolling) if that is too slow.
  const [lapsed, setLapsed] = useState<number | null>(null);
  const accessEnds = supportAccess?.until.getTime();
  useEffect(() => {
    if (accessEnds === undefined) return;
    const wait = setTimeout(() => setLapsed(accessEnds), Math.max(0, accessEnds - Date.now()));
    return () => clearTimeout(wait);
  }, [accessEnds]);
  const menuRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  // The bar's height, for a page's own sticky header to sit under it (JobHeader's `--shell-top`).
  useEffect(() => {
    const bar = headerRef.current;
    if (!bar) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty('--shell-top', `${bar.offsetHeight}px`);
    publish();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(publish);
    watch.observe(bar);
    return () => {
      watch.disconnect();
      root.style.removeProperty('--shell-top');
    };
  }, []);
  // The heights of the page header that stays and of the bottom bar (styles.css `data-page-header`, `data-page-bar`),
  // for what must clear them (--sticky-offset, the area's height). A page swaps both on navigation, so it is watched.
  useEffect(() => {
    const page = pageRef.current;
    if (!page || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    // A header inside a group that sticks as a whole (the job's) is not the one that stays.
    const parts = [
      ['--page-header', '[data-page-header]:not([data-page-header-group] *)'],
      ['--page-bar', '[data-page-bar]'],
    ] as const;
    const found = new Map<string, Element | null>();
    const publish = () => {
      for (const [name] of parts) {
        const part = found.get(name);
        if (part) root.style.setProperty(name, `${part.getBoundingClientRect().height}px`);
        else root.style.removeProperty(name);
      }
    };
    const size = new ResizeObserver(publish);
    const find = () => {
      const now = parts.map(([name, selector]) => [name, page.querySelector(selector)] as const);
      if (now.every(([name, part]) => (found.get(name) ?? null) === part)) return;
      size.disconnect();
      for (const [name, part] of now) {
        found.set(name, part);
        if (part) size.observe(part);
      }
      publish();
    };
    find();
    const pages = new MutationObserver(find);
    pages.observe(page, { childList: true, subtree: true });
    return () => {
      pages.disconnect();
      size.disconnect();
      for (const [name] of parts) root.style.removeProperty(name);
    };
  }, []);
  // The opened menu takes focus, so keyboard users land in it rather than behind it.
  useEffect(() => {
    if (navOpen) listRef.current?.querySelector('a')?.focus();
  }, [navOpen]);
  // Escape closes the opened menu and returns focus to its button.
  // Tab stays inside the opened menu (the bar and the navigation) until it is closed; the page behind is not reached.
  useEffect(() => {
    if (!navOpen) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && !window.matchMedia('(min-width: 1024px)').matches) {
        const roots = [headerRef.current, navRef.current];
        const stops = roots
          .flatMap((root) => [
            ...(root?.querySelectorAll<HTMLElement>(
              'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
            ) ?? []),
          ])
          .filter((el) => el.offsetParent !== null);
        const [first, last] = [stops[0], stops.at(-1)];
        const active = document.activeElement;
        // Focus outside both roots (the page behind) is sent into the menu, to its first stop (last on Shift+Tab).
        const outside = !roots.some((root) => root?.contains(active));
        const wrapTo = outside
          ? e.shiftKey
            ? last
            : first
          : e.shiftKey
            ? active === first
              ? last
              : null
            : active === last
              ? first
              : null;
        if (wrapTo) {
          e.preventDefault();
          wrapTo.focus();
        }
        return;
      }
      // An open panel in the bar (the operator's account) took this Escape: it closes alone, the menu stays.
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      onCloseNav();
      menuRef.current?.focus();
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [navOpen, onCloseNav]);
  // The account page is linked from the avatar, not the sidebar (AIV-P1-228).
  const sidebar = screens.filter(
    (screen): screen is Exclude<NavigationEntry, { account: true }> => !('account' in screen),
  );
  const foot = sidebar.filter((screen) => 'foot' in screen);
  const sections = sidebar.filter((screen) => !('foot' in screen));
  // In the sidebar for a member, under the avatar for the operator.
  const signOutForm = (
    <form action={signOutAction}>
      <button type="submit" className={`${navLink} w-full cursor-pointer`}>
        <svg {...navIcon}>
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
        {t('signOut')}
      </button>
    </form>
  );
  return (
    // Under 1024px: header, then the opened menu, then the page stack in one column.
    // From 1024 px the window never scrolls (owner, 27 Dec 2026, AIV-P1-760): the top bar and sidebar are fixed, and the
    // page scrolls in its own area (`data-page-scroll`, styles.css) under a page header that stays. Below 1024 px the
    // page scrolls as a whole, with the menu under the bar.
    // Back and Forward put the area back where it was (useShellController), as the browser does for a window.
    // Printed, only the page is: no top bar or sidebar (AIV-P1-165).
    <div className="min-h-screen print:block">
      <header
        ref={headerRef}
        className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface px-4 md:px-6 py-1 md:py-2.5 lg:sticky lg:top-0 lg:z-30 lg:ms-(--shell-rail) print:hidden"
      >
        <Button
          variant="ghost"
          ref={menuRef}
          className="lg:hidden"
          aria-label={navOpen ? t('nav.close') : t('nav.open')}
          aria-expanded={navOpen}
          aria-controls={navId}
          onClick={onToggleNav}
        >
          <svg {...icon} className="size-5">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          {t('nav.menu')}
        </Button>
        <Link
          href={operator?.home ?? '/app'}
          className="flex min-h-11 items-center gap-2 font-display text-section text-text md:hidden"
        >
          {operator ? (
            <Logo wordmark={t('wordmark')} suffix={operator.title} stacked />
          ) : (
            <>
              <Image
                src="/brand/credalent-mark.png"
                alt=""
                width={28}
                height={28}
                className="rounded-lg ring-1 ring-border-strong"
              />
              <span className="max-sm:sr-only">{t('wordmark')}</span>
            </>
          )}
        </Link>
        {search && (
          <search
            className={`md:min-w-0 md:flex-1 md:basis-64 md:max-w-md ${
              !operator
                ? 'max-md:ms-auto max-md:flex-none'
                : navOpen
                  ? 'max-md:order-last max-md:basis-full max-md:pb-2'
                  : 'max-md:hidden'
            }`}
          >
            {search}
          </search>
        )}
        {/* Under 768 px the avatar stays in the bar and this group is the row under it, shown with the opened menu. */}
        <div className="contents md:ms-auto md:flex md:shrink-0 md:items-center md:gap-2">
          <div
            className={`${navOpen ? 'flex' : 'hidden md:flex'} flex-wrap items-center gap-2 md:flex-nowrap max-md:order-last max-md:basis-full max-md:pb-2`}
          >
            {member && (
              <WorkspaceSwitcher name={member.workspace.name} options={workspaces} onSwitch={onSwitchWorkspace} />
            )}
            {member?.workspace.synthetic && (
              <Chip
                tone="info"
                icon={
                  <svg {...icon}>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 11v5M12 8h.01" />
                  </svg>
                }
              >
                {t('synthetic')}
              </Chip>
            )}
            <IconButton
              variant="ghost"
              label={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
              onClick={onToggleTheme}
              icon={
                <svg {...icon} className="size-5">
                  {theme === 'dark' ? (
                    <>
                      <circle cx="12" cy="12" r="4" />
                      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                    </>
                  ) : (
                    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
                  )}
                </svg>
              }
            />
          </div>
          {bell}
          {/* AIV-P1-228: the avatar opens the member's account page and shows initials only. The operator has no
              account page: the avatar opens who is acting (AIV-P2-052) and "Sign out". */}
          {member ? (
            <Link
              href="/app/account"
              aria-current={activeId === 'account' ? 'page' : undefined}
              className={`flex items-center gap-2 text-meta font-bold text-text-2 hover:text-text ${search ? '' : 'max-md:ms-auto'}`}
            >
              <Avatar name={member.name} className="pointer-coarse:size-11" />
              <span className="sr-only">{t('account', { name: member.name })}</span>
            </Link>
          ) : (
            operator && (
              <Popover
                label={t('account', { name: operator.who.name })}
                trigger={
                  <button
                    type="button"
                    className="grid size-11 cursor-pointer place-items-center rounded-full max-md:ms-auto"
                  >
                    <Avatar name={operator.who.name} />
                    <span className="sr-only">{t('account', { name: operator.who.name })}</span>
                  </button>
                }
              >
                <p className="flex min-w-0 flex-col">
                  <span className="truncate font-bold">{operator.who.name}</span>
                  <span className="truncate text-meta text-text-2" title={operator.who.email}>
                    {operator.who.email}
                  </span>
                </p>
                {signOutForm}
              </Popover>
            )
          )}
        </div>
      </header>
      {/* AIV-P2-029: a floating window and its corner icon (owner, 18 Dec 2026), outside the header so a phone's closed menu does not hide it. */}
      {assistant}
      <nav
        ref={navRef}
        id={navId}
        aria-label={operator?.navLabel ?? t('nav.label')}
        className={`${navOpen ? 'flex' : 'hidden'} flex-col gap-5 border-b border-border bg-surface px-3 py-4 lg:pt-0 lg:scroll-pt-20 lg:fixed lg:inset-y-0 lg:start-0 lg:z-30 lg:flex lg:w-(--shell-rail) lg:overflow-y-auto lg:border-e lg:border-b-0 print:hidden`}
      >
        {/* The lockup stays put while the links scroll under it on a short window (owner, 27 Dec 2026): it holds the
            rail's top padding, so nothing shows above it, and the rail's scroll padding keeps a focused link out from under it. */}
        <Link
          href={operator?.home ?? '/app'}
          onClick={onCloseNav}
          className={`flex items-center gap-3 bg-surface px-3 font-display text-section text-text lg:sticky lg:top-0 lg:z-10 lg:box-content lg:pt-3 ${operator ? 'min-h-11' : 'h-11'}`}
        >
          {operator ? (
            <Logo wordmark={t('wordmark')} suffix={operator.title} stacked />
          ) : (
            <>
              <Image
                src="/brand/credalent-mark.png"
                alt=""
                width={30}
                height={30}
                className="rounded-lg ring-1 ring-border-strong"
              />
              {t('wordmark')}
            </>
          )}
        </Link>
        <ul ref={listRef} className="flex flex-col gap-1">
          {operator?.groups.map((group) => (
            <li key={group.id} className="not-first:mt-3">
              <p id={`${navId}-${group.id}`} className="mb-0.5 px-3 text-eyebrow text-text-3 uppercase">
                {group.label}
              </p>
              <ul aria-labelledby={`${navId}-${group.id}`} className="flex flex-col pointer-coarse:gap-1">
                {group.items.map(({ id, href, label, icon: itemIcon, count }) => (
                  <li key={id}>
                    <Link
                      href={href}
                      onClick={onCloseNav}
                      aria-current={id === operator.activeId ? 'page' : undefined}
                      className={operatorLink}
                    >
                      <svg {...navIcon}>{itemIcon}</svg>
                      {label}
                      {/* The space keeps the link's name "Support 7" for assistive technology. */}
                      {!!count && (
                        <>
                          {' '}
                          <span className="ms-auto text-meta tabular-nums">{count}</span>
                        </>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
          {sections.map(({ id, path, ...screen }) => (
            <li key={id}>
              <Link
                href={path}
                onClick={onCloseNav}
                aria-current={id === activeId ? 'page' : undefined}
                // "Team" sits under Settings, so it shows the same lock (AIV-P2-208, AIV-P1-480).
                {...(secondFactorMissing &&
                  'lock' in screen && { 'aria-label': t('nav.teamLocked'), title: t('nav.teamLocked') })}
                className={navLink}
              >
                <svg {...navIcon}>{sectionIcons[id]}</svg>
                {t(`nav.${id}`)}
                {secondFactorMissing && 'lock' in screen && lockIcon}
                {counts[id] !== undefined && (
                  // The space keeps the link's name "Interviews 5" for assistive technology.
                  <>
                    {' '}
                    <span
                      aria-hidden={id === 'interviews' && interviewsDue !== undefined}
                      className="ms-auto text-meta tabular-nums"
                    >
                      {counts[id]}
                    </span>
                    {id === 'interviews' && interviewsDue !== undefined && (
                      <span className="sr-only">
                        {t('nav.interviewsBadge', {
                          interviews: counts[id] ?? 0,
                          due: interviewsDue,
                        })}
                      </span>
                    )}
                  </>
                )}
              </Link>
            </li>
          ))}
        </ul>
        {clients && (
          <div className="flex flex-col gap-1">
            {/* oxlint-disable-next-line next/no-html-link-for-pages -- a plain anchor fires hashchange on Settings itself, which opens the area that holds Clients; Link's hash navigation fires no event */}
            <a href="/app/settings#clients" onClick={onCloseNav} className={navLink}>
              {t('nav.clients')}
            </a>
            <ul className="flex flex-col gap-1 ps-3">
              {clients.map(({ id, name }) => (
                <li key={id}>
                  {/* The client's opaque id, never its name, goes in the URL. */}
                  <Link href={`/app/jobs?client=${id}`} onClick={onCloseNav} className={navLink}>
                    {name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!operator && (
          <div className="mt-auto border-t border-border pt-3">
            {foot.map((screen) => {
              const { id, path } = screen;
              const locked = secondFactorMissing && 'lock' in screen;
              return (
                <Link
                  key={id}
                  href={path}
                  onClick={onCloseNav}
                  aria-current={id === activeId ? 'page' : undefined}
                  // Status travels with an icon and a word: the lock, and the name that says why (AIV-P1-480).
                  {...(locked && { 'aria-label': t('nav.settingsLocked'), title: t('nav.settingsLocked') })}
                  className={navLink}
                >
                  <svg {...navIcon}>{sectionIcons[id]}</svg>
                  {t(`nav.${id}`)}
                  {locked && lockIcon}
                </Link>
              );
            })}
            {signOutForm}
          </div>
        )}
      </nav>
      <div ref={pageRef} data-page-scroll className="lg:ms-(--shell-rail) print:ms-0">
        <PageContainer as="main" id="content" data-page-shell compact={Boolean(operator)} tabIndex={-1}>
          {/* The workspace's notices. In a box of their own, so the styles know when one sits above the page's header
              (its sticky rule then leaves the notice alone); no box while there is none. */}
          <div data-page-notices className="flex flex-col gap-6 empty:hidden">
            {/* AIV-P2-037: the operator's reason is never shown to members; the server refuses new work on its own. */}
            {member?.workspace.status === 'suspended' && <Note className="max-w-none">{t('paused')}</Note>}
            {supportAccess && lapsed !== accessEnds && (
              <Note tone="warn" lead={t('supportAccess.lead')} className="max-w-none">
                {t('supportAccess.body', { until: supportAccess.until, zone })}{' '}
                {supportAccess.manage && (
                  <Link href="/app/settings/support-access" className="font-bold underline">
                    {t('supportAccess.manage')}
                  </Link>
                )}
              </Note>
            )}
            {/* AIV-P5-057: shown to admins only (the server decides); nothing is paused, so no lock, price or link. */}
            {member?.trialEnded && (
              <Note className="flex max-w-none items-start gap-2">
                <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>{t('trialEnded')}</span>
              </Note>
            )}
          </div>
          {children}
        </PageContainer>
      </div>
    </div>
  );
}
