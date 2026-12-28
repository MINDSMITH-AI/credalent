import { usePathname } from 'next/navigation';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { activeScreen } from '../domain/navigation.ts';
import type { ThemeChoice } from '../domain/shell.ts';
import { switchWorkspace } from '../services/switchWorkspace.ts';
import { useThemeChoice } from './useThemeChoice.ts';

/**
 * How far each page of this visit was scrolled, by path: opaque ids only, kept in memory, never stored. By path and not
 * by query, because a filter, sort or tick rewrites the query without a scroll (AIV-P1-496), and so two history
 * entries of one path share a place: the last one scrolled wins, which is close enough for Back.
 */
const scrolled = new Map<string, number>();
const here = () => window.location.pathname;

// What says the person is moving the page themselves.
const MOVES = ['wheel', 'touchstart', 'pointerdown', 'mousedown', 'keydown'] as const;

/**
 * Puts the area back where the page was. A page still showing its (shorter) loading skeleton scrolls only that far, so
 * it is tried again as the page draws, until it is there or the person moves. Returns what gives up.
 */
// shortcut: a scroll with no input event (assistive technology's own) is not taken as the person moving while the page
// stays too short; watch `scroll` positions too if one is reported.
function restore(area: Element, top: number, done: () => void) {
  const observer = new MutationObserver(() => go());
  const stop = () => {
    observer.disconnect();
    for (const move of MOVES) window.removeEventListener(move, stop, true);
    done();
  };
  const go = () => {
    area.scrollTo?.(0, top);
    // A zoomed window scrolls in fractions of a pixel.
    if (area.scrollTop >= top - 1) stop();
  };
  observer.observe(area, { childList: true, subtree: true });
  for (const move of MOVES) window.addEventListener(move, stop, { capture: true, passive: true });
  go();
  return stop;
}

export function useShellController(initialTheme: ThemeChoice) {
  const [navOpen, setNavOpen] = useState(false);
  const { theme, onChoose } = useThemeChoice(initialTheme);
  const pathname = usePathname();
  // From 1024 px the page's own area scrolls, not the window, so what the browser does for a window is done here: the
  // area remembers how far each page was scrolled, Back and Forward put it back (AIV-P1-496: Back from a profile keeps
  // your place in the ranking), and a new page starts at its top. A link to a place in the page (#clients) keeps the
  // browser's own scroll to it.
  const popped = useRef<number | null>(null);
  const shown = useRef<string | null>(null);
  // While a place is being put back, what a shorter skeleton can scroll to does not replace the remembered one.
  const restoring = useRef(false);
  // Read by the effect below without making it run when the menu opens or closes.
  const menuOpen = useRef(navOpen);
  useEffect(() => {
    menuOpen.current = navOpen;
  }, [navOpen]);
  useEffect(() => {
    const area = document.querySelector('[data-page-scroll]');
    if (!area) return;
    const remember = () => {
      if (!restoring.current) scrolled.set(here(), area.scrollTop);
    };
    // Read at once: the page behind is still drawn, and its own scroll events must not replace the remembered place.
    // Only when Back leads to another path: one that stays on this page (a # link, ?page=2 to ?page=1) draws no new
    // page, so nothing would use the place up and the next page would open at it. The same for a Forward back to this
    // page before the other one was drawn.
    const pop = () => {
      popped.current = here() === shown.current ? null : (scrolled.get(here()) ?? 0);
    };
    area.addEventListener('scroll', remember, { passive: true });
    window.addEventListener('popstate', pop);
    return () => {
      area.removeEventListener('scroll', remember);
      window.removeEventListener('popstate', pop);
    };
  }, []);
  useEffect(() => {
    if (shown.current === pathname) return;
    const first = shown.current === null;
    shown.current = pathname;
    const back = popped.current;
    popped.current = null;
    const page = document.getElementById('content');
    const active = document.activeElement;
    if (first) {
      // The first page is where the browser put it: nothing is scrolled, and the focus is taken only from nobody, so
      // PageDown and Space scroll the page at once. The cost: Tab then starts in the page, and the skip link and the
      // top bar are a Shift+Tab away. Without the focus the keyboard would scroll nothing until a click.
      // A # link keeps its own place for the next Tab.
      if (active === document.body && !window.location.hash) page?.focus({ preventScroll: true });
      return;
    }
    const area = document.querySelector('[data-page-scroll]');
    let giveUp: (() => void) | undefined;
    if (area && back !== null) {
      restoring.current = true;
      giveUp = restore(area, back, () => (restoring.current = false));
    } else if (!window.location.hash) area?.scrollTo?.(0, 0);
    // The keyboard scrolls what holds the focus: on a new page the page takes it. Not from anything that took the
    // focus on purpose outside the page: a dialog, a menu or list that is open, the assistant, or the shell's own
    // opened menu. The page draws no ring (globals.css `main#content:focus-visible`).
    const held = active?.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-assistant-drawer]');
    if (page && !page.contains(active) && !held && !menuOpen.current) page.focus({ preventScroll: true });
    return giveUp;
  }, [pathname]);
  return {
    activeId: activeScreen(pathname),
    navOpen,
    onToggleNav: () => setNavOpen((open) => !open),
    // Stable, so the shell's Escape listener is not re-attached on every render.
    onCloseNav: useCallback(() => setNavOpen(false), []),
    // The action re-checks membership and redirects to My desk of the chosen workspace, or to the 403 page.
    onSwitchWorkspace: (workspaceId: string) => {
      startTransition(() => switchWorkspace(workspaceId));
    },
    theme,
    onToggleTheme: () => onChoose(theme === 'dark' ? 'light' : 'dark'),
  };
}
