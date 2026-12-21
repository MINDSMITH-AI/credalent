import { usePathname, useSearchParams } from 'next/navigation';
import { navOf, parseOrigin } from '@/features/interviews/domain/origin.ts';
import { startTransition, useCallback, useState } from 'react';
import { activeScreen } from '../domain/navigation.ts';
import type { ThemeChoice } from '../domain/shell.ts';
import { switchWorkspace } from '../services/switchWorkspace.ts';
import { useThemeChoice } from './useThemeChoice.ts';

export function useShellController(initialTheme: ThemeChoice) {
  const pathname = usePathname();
  const from = useSearchParams().get('from');
  const [navOpen, setNavOpen] = useState(false);
  const { theme, onChoose } = useThemeChoice(initialTheme);
  return {
    // A scorecard opened from a job or a person keeps that section lit (AIV-P1-710).
    activeId: (inScorecard(pathname) && navOf(parseOrigin(from))) || activeScreen(pathname),
    navOpen,
    onToggleNav: () => setNavOpen((open) => !open),
    // Stable, so the shell's Escape listener is not re-attached on every render.
    onCloseNav: useCallback(() => setNavOpen(false), [setNavOpen]),
    // The action re-checks membership and redirects to My desk of the chosen workspace, or to the 403 page.
    onSwitchWorkspace: (workspaceId: string) => {
      startTransition(() => switchWorkspace(workspaceId));
    },
    theme,
    onToggleTheme: () => onChoose(theme === 'dark' ? 'light' : 'dark'),
  };
}

const inScorecard = (pathname: string) => /^\/app\/interviews\/[^/]+(\/live)?$/.test(pathname);
