import { useState, useSyncExternalStore } from 'react';
import type { Theme, ThemeChoice } from '../domain/shell.ts';
import { applyTheme, systemTheme, watchSystemTheme } from '../services/dom.ts';
import { setTheme } from '../services/theme.ts';

/** The theme choice, and the theme it shows now (the system's when the choice is "system"). */
export function useThemeChoice(initial: ThemeChoice) {
  const [choice, setChoiceState] = useState(initial);
  const system = useSyncExternalStore(watchSystemTheme, systemTheme, (): Theme => 'light');
  const show = (value: ThemeChoice) => {
    setChoiceState(value);
    applyTheme(value);
  };
  return {
    choice,
    theme: choice === 'system' ? system : choice,
    onChoose: (next: ThemeChoice) => {
      const before = choice;
      show(next);
      // Not saved means not switched: put the page back rather than show a theme the next load will drop.
      setTheme(next).catch(() => show(before));
    },
  };
}
