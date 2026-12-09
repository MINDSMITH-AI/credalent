import { usePathname } from 'next/navigation';
import { startTransition, useCallback, useState } from 'react';
import { activeScreen } from '../domain/navigation.ts';
import type { ThemeChoice } from '../domain/shell.ts';
import { switchWorkspace } from '../services/switchWorkspace.ts';
import { useThemeChoice } from './useThemeChoice.ts';

export function useShellController(initialTheme: ThemeChoice) {
  const [navOpen, setNavOpen] = useState(false);
  const { theme, onChoose } = useThemeChoice(initialTheme);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  return {
    activeId: activeScreen(usePathname()),
    navOpen,
    onToggleNav: () => setNavOpen((open) => !open),
    // Stable, so the shell's Escape listener is not re-attached on every render.
    onCloseNav: useCallback(() => setNavOpen(false), []),
    switcherOpen,
    onToggleSwitcher: () => setSwitcherOpen((open) => !open),
    onCloseSwitcher: useCallback(() => setSwitcherOpen(false), []),
    // The action re-checks membership and redirects to My desk of the chosen workspace, or to the 403 page.
    onSwitchWorkspace: (workspaceId: string) => {
      setSwitcherOpen(false);
      startTransition(() => switchWorkspace(workspaceId));
    },
    theme,
    onToggleTheme: () => onChoose(theme === 'dark' ? 'light' : 'dark'),
  };
}
