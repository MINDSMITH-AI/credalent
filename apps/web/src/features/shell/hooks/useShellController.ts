import { usePathname } from 'next/navigation';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { activeScreen } from '../domain/navigation.ts';
import type { ThemeChoice } from '../domain/shell.ts';
import { switchWorkspace } from '../services/switchWorkspace.ts';
import { useThemeChoice } from './useThemeChoice.ts';

/** How far each page of this visit was scrolled, by path and query: opaque ids only, kept in memory, never stored. */
const scrolled = new Map<string, number>();
const here = () => window.location.pathname + window.location.search;

export function useShellController(initialTheme: ThemeChoice) {
  const [navOpen, setNavOpen] = useState(false);
  const { theme, onChoose } = useThemeChoice(initialTheme);
  const pathname = usePathname();
  // From 1024 px the page's own area scrolls, not the window, so what the browser does for a window is done here: the
  // area remembers how far each page was scrolled, Back and Forward put it back (AIV-P1-496: Back from a profile keeps
  // your place in the ranking), and a new page starts at its top. A link to a place in the page (#clients) keeps the
  // browser's own scroll to it.
  const popped = useRef<number | null>(null);
  useEffect(() => {
    const area = document.querySelector('[data-page-scroll]');
    if (!area) return;
    const remember = () => scrolled.set(here(), area.scrollTop);
    // Read at once: the page behind is still drawn, and its own scroll events must not replace the remembered place.
    const pop = () => {
      popped.current = scrolled.get(here()) ?? 0;
    };
    area.addEventListener('scroll', remember, { passive: true });
    window.addEventListener('popstate', pop);
    return () => {
      area.removeEventListener('scroll', remember);
      window.removeEventListener('popstate', pop);
    };
  }, []);
  useEffect(() => {
    const back = popped.current;
    popped.current = null;
    if (pathname && !window.location.hash) document.querySelector('[data-page-scroll]')?.scrollTo?.(0, back ?? 0);
    // The keyboard scrolls what holds the focus: on a new page, and on the first, the page takes it unless something
    // in it, a dialog or the assistant already has it. Without this PageDown and Space do nothing until a click.
    const page = document.getElementById('content');
    const active = document.activeElement;
    if (page && !page.contains(active) && !active?.closest('[role="dialog"], [data-assistant-drawer]'))
      page.focus({ preventScroll: true });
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
