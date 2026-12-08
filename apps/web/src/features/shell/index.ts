// The shell feature's API for other features (ADR-003): the theme choice the public footers use (AIV-P1-355).
// PageHeader moved to @credalent/ui (AIV-P1-338).
export { ThemeSwitch } from './components/ThemeSwitch.tsx';
export type { ThemeSwitchProps } from './components/ThemeSwitch.tsx';
export { useThemeChoice } from './hooks/useThemeChoice.ts';
export type { ThemeChoice } from './domain/shell.ts';
