// Deviation from the Main artboard: no "Credalent website" link in the sidebar footer (owner decision, 20 Nov 2026).
// Deviation (AIV-P1-165): an agency's sidebar adds "Clients" under the sections, each client linking to its jobs.
// Deviation (AIV-P1-166): "Clients" and its client links carry no icon; the artboard draws none for them.
// Deviation (AIV-P1-228): the avatar is a link to the member's account page (connected apps), drawn as before but
// 44 px on touch (DESIGN.md target size); from 768 px up it carries the visible label "Your account" (AIV-P1-382).
// AIV-P1-358: under 768 px the top bar is one row of at most 56 px: "Menu", the logo, a search icon button and the
// avatar. The workspace, "Synthetic demo data", theme and assistant controls open under it with the menu, so nothing
// loses reachability; from 768 px up the bar is as before. Nothing here is recruiter-only: a later operator console is
// composed through this frame with its own screens, search and assistant.
// AIV-P1-335: the operator console is composed through this same frame: `operator` replaces the recruiter sections with
// its own, and `member`, `search` and `assistant` are left out (no workspace, no search). Deviations from AOverview: no
// "Billing and plans", "System health" or "Privacy requests" items (their screens are not built), no
// "Credalent website" link, no search box and no "Synthetic demo data" chip in the bar; Approvals is an extra item.
// Deviation (AIV-P1-462): the sidebar's top padding is 12 px from 1024 px, not the artboard's 16 px, so its logo row
// shares the 64 px top bar's centre line (the operator console's sidebar too).
// Section counts only where a contract supplies a real one (AGENTS.md 1.7, AIV-P1-094): Inbox (AIV-P1-021), Interviews
// (AIV-P2-002).
import { useTranslations } from '@credalent/i18n/react';
import { Button, Note } from '@credalent/ui';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { Route } from 'next';
import type { NavigationEntry, ScreenId } from '../domain/navigation.ts';
import type { Member, SwitcherOption, Theme } from '../domain/shell.ts';
import { WorkspaceSwitcher } from './WorkspaceSwitcher.tsx';

/** The operator console's navigation and identity (AIV-P1-335): its sections replace the recruiter ones. */
export type OperatorFrame = {
  /** Where the logo links, and the line under it ("Platform admin"). */
  home: Route;
  title: string;
  /** The navigation landmark's name. */
  navLabel: string;
  /** `icon` is the inside of a 24 px, 1.75 stroke svg. */
  items: readonly { id: string; href: Route; label: string; icon: ReactNode }[];
  activeId: string | undefined;
  /** The signed-in operator's own name and email only: the list of operators is never shown (ADR-012 point 1). */
  who: { name: string; email: string; initials: string };
  /** The standing reminder that the console holds platform metadata only (ADR-012 point 7). */
  notice: string;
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
  switcherOpen: boolean;
  onToggleSwitcher: () => void;
  onCloseSwitcher: () => void;
  onSwitchWorkspace: (workspaceId: string) => void;
  activeId: ScreenId | undefined;
  navOpen: boolean;
  onToggleNav: () => void;
  onCloseNav: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  /** The server action that ends the session and lands on the sign-in page. */
  signOutAction: () => Promise<void>;
  /** The top-bar search (AIV-P1-049), composed by the app. */
  search: ReactNode;
  /** The top bar's "Ask Credalent" and its drawer (AIV-P2-029), composed by the app; null for a member who may not ask. */
  assistant?: ReactNode;
  children: ReactNode;
};

const navLink =
  'flex h-10 items-center gap-2.5 rounded-control px-2.5 font-medium text-text-2 pointer-coarse:min-h-11 ' +
  'transition-colors duration-motion ease-case motion-reduce:transition-none hover:bg-surface-subtle hover:text-text ' +
  'aria-[current=page]:bg-action aria-[current=page]:font-semibold aria-[current=page]:text-on-action';

const avatar =
  'grid size-9 place-items-center rounded-full border border-border bg-surface-subtle text-meta font-semibold text-text-2 pointer-coarse:size-11';

const icon = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, 'aria-hidden': true };

// The Main artboard's 18 px section icons (AIV-P1-166), paths copied from Main.dc.html.
const navIcon = { ...icon, strokeLinecap: 'round', strokeLinejoin: 'round', className: 'size-4.5 shrink-0' } as const;
const sectionIcons: Record<Exclude<ScreenId, 'account'>, ReactNode> = {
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
  pool: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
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
  switcherOpen,
  onToggleSwitcher,
  onCloseSwitcher,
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
  children,
}: AppShellProps) {
  const t = useTranslations('shell');
  const navId = useId();
  const menuRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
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
      if (e.key !== 'Escape') return;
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
  return (
    // Under 1024px the grid falls away: header, then the opened menu, then the page stack in one column.
    // Printed, only the page is: no top bar or sidebar (AIV-P1-165).
    <div className="min-h-screen lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] print:block">
      <header
        ref={headerRef}
        className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface px-[clamp(1rem,3vw,2rem)] py-1 md:py-2.5 lg:col-start-2 print:hidden"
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
          <Image
            src="/brand/credalent-mark.png"
            alt=""
            width={28}
            height={28}
            className="rounded-lg ring-1 ring-border-strong"
          />
          {t('wordmark')}
        </Link>
        {search && (
          <search className="max-md:ms-auto max-md:flex-none md:min-w-0 md:flex-1 md:basis-64 md:max-w-md">
            {search}
          </search>
        )}
        {/* Under 768 px the avatar stays in the bar and this group is the row under it, shown with the opened menu. */}
        <div className="contents md:ms-auto md:flex md:shrink-0 md:items-center md:gap-2">
          <div
            className={`${navOpen ? 'flex' : 'hidden md:flex'} flex-wrap items-center gap-2 md:flex-nowrap max-md:order-last max-md:basis-full max-md:pb-2`}
          >
            {member && (
              <WorkspaceSwitcher
                name={member.workspace.name}
                options={workspaces}
                open={switcherOpen}
                onToggle={onToggleSwitcher}
                onClose={onCloseSwitcher}
                onSwitch={onSwitchWorkspace}
              />
            )}
            {member?.workspace.synthetic && (
              <span className="inline-flex h-7 items-center gap-1.5 rounded-tag border border-info-border bg-info-bg px-2 text-meta font-semibold text-info-text">
                <svg {...icon} className="size-4">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v5M12 8h.01" />
                </svg>
                {t('synthetic')}
              </span>
            )}
            <Button
              variant="ghost"
              size="iconOnly"
              aria-label={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
              onClick={onToggleTheme}
            >
              {/* The icon is the theme the button switches to: a sun in dark, a moon in light (AIV-P1-497). */}
              <svg {...icon} className="size-5" data-icon={theme === 'dark' ? 'sun' : 'moon'}>
                {theme === 'dark' ? (
                  <>
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                  </>
                ) : (
                  <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
                )}
              </svg>
            </Button>
            {/* AIV-P2-029: after the theme toggle, beside the avatar, as the artboards place it. */}
            {assistant}
          </div>
          {/* AIV-P1-228: the avatar opens the member's account page; AIV-P1-382 labels it from 768 px up (its name below
              already starts with these words). The operator has no account page: the avatar only says who is acting. */}
          {member ? (
            <Link
              href="/app/account"
              aria-current={activeId === 'account' ? 'page' : undefined}
              className={`flex items-center gap-2 text-meta font-semibold text-text-2 hover:text-text ${search ? '' : 'max-md:ms-auto'}`}
            >
              <span aria-hidden="true" className={avatar}>
                {member.initials}
              </span>
              <span aria-hidden="true" className="max-md:hidden">
                {t('accountEntry')}
              </span>
              <span className="sr-only">{t('account', { name: member.name })}</span>
            </Link>
          ) : (
            operator && (
              <span className={`${avatar} max-md:ms-auto`}>
                <span aria-hidden="true">{operator.who.initials}</span>
                <span className="sr-only">{t('account', { name: operator.who.name })}</span>
              </span>
            )
          )}
        </div>
      </header>
      {/* The sidebar's panel down the whole page (AIV-P1-292): the sticky nav fills the viewport, this fills the column
          below it on a page longer than the screen, so the page background never shows under the sidebar. */}
      <div
        aria-hidden="true"
        className="hidden border-e border-border bg-surface lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:block print:hidden"
      />
      <nav
        ref={navRef}
        id={navId}
        aria-label={operator?.navLabel ?? t('nav.label')}
        className={`${navOpen ? 'flex' : 'hidden'} flex-col gap-5 border-b border-border bg-surface px-3 py-4 lg:pt-3 lg:sticky lg:top-0 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:flex lg:h-screen lg:overflow-y-auto lg:border-e lg:border-b-0 print:hidden`}
      >
        <Link
          href={operator?.home ?? '/app'}
          onClick={onCloseNav}
          className={`flex items-center gap-2.5 px-2.5 font-display text-section text-text pointer-coarse:min-h-11 ${operator ? 'min-h-10' : 'h-10'}`}
        >
          <Image
            src="/brand/credalent-mark.png"
            alt=""
            width={30}
            height={30}
            className="rounded-lg ring-1 ring-border-strong"
          />
          {operator ? (
            <span className="flex flex-col leading-tight">
              {t('wordmark')}
              <span className="font-sans text-meta font-normal text-text-2">{operator.title}</span>
            </span>
          ) : (
            t('wordmark')
          )}
        </Link>
        <ul ref={listRef} className="flex flex-col gap-0.5">
          {operator?.items.map(({ id, href, label, icon: itemIcon }) => (
            <li key={id}>
              <Link
                href={href}
                onClick={onCloseNav}
                aria-current={id === operator.activeId ? 'page' : undefined}
                className={navLink}
              >
                <svg {...navIcon}>{itemIcon}</svg>
                {label}
              </Link>
            </li>
          ))}
          {sections.map(({ id, path }) => (
            <li key={id}>
              <Link
                href={path}
                onClick={onCloseNav}
                aria-current={id === activeId ? 'page' : undefined}
                className={navLink}
              >
                <svg {...navIcon}>{sectionIcons[id]}</svg>
                {t(`nav.${id}`)}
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
          <div className="flex flex-col gap-0.5">
            {/* oxlint-disable-next-line next/no-html-link-for-pages -- a plain anchor fires hashchange on Settings itself, which opens the area that holds Clients; Link's hash navigation fires no event */}
            <a href="/app/settings#clients" onClick={onCloseNav} className={navLink}>
              {t('nav.clients')}
            </a>
            <ul className="flex flex-col gap-0.5 ps-3">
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
        <div className="mt-auto border-t border-border pt-3">
          {operator && (
            <div className="mb-3 flex flex-col gap-3">
              <p className="px-2.5 text-meta text-text-2">{operator.notice}</p>
              <p className="flex min-w-0 flex-col rounded-control bg-surface-subtle p-2.5">
                <span className="truncate text-body font-semibold text-text">{operator.who.name}</span>
                <span className="truncate text-meta text-text-2" title={operator.who.email}>
                  {operator.who.email}
                </span>
              </p>
            </div>
          )}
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
                {locked && (
                  <svg {...navIcon} className="ms-auto size-4 shrink-0">
                    <rect x="5" y="11" width="14" height="9" rx="2" />
                    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                  </svg>
                )}
              </Link>
            );
          })}
          <form action={signOutAction}>
            <button type="submit" className={`${navLink} w-full cursor-pointer`}>
              <svg {...navIcon}>
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
              {t('signOut')}
            </button>
          </form>
        </div>
      </nav>
      <main
        id="content"
        data-page-shell
        tabIndex={-1}
        className="w-full px-[clamp(1rem,3vw,2rem)] pt-6 pb-14 lg:col-start-2"
      >
        {/* AIV-P2-037: the operator's reason is never shown to members; the server refuses new work on its own. */}
        {member?.workspace.status === 'suspended' && <Note className="mb-6 max-w-none">{t('paused')}</Note>}
        {children}
      </main>
    </div>
  );
}
