import { usePathname } from 'next/navigation';
import { startTransition, useCallback, useEffect, useState } from 'react';
import { activeScreen } from '../domain/navigation.ts';
import type { ThemeChoice } from '../domain/shell.ts';
import { switchWorkspace } from '../services/switchWorkspace.ts';
import { useThemeChoice } from './useThemeChoice.ts';

export function useShellController(initialTheme: ThemeChoice) {
  const [navOpen, setNavOpen] = useState(false);
  const { theme, onChoose } = useThemeChoice(initialTheme);
  const pathname = usePathname();
  // A new page starts at its top: from 1024 px the page's own area scrolls, not the window, and Next resets only the
  // window. A link to a place in the page (#clients) keeps the browser's own scroll to it.
  useEffect(() => {
    if (pathname && !window.location.hash) document.querySelector('[data-page-scroll]')?.scrollTo?.(0, 0);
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
