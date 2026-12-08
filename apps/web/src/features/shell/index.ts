// The shell feature's API for other features (ADR-003): the page header every recruiter page shares, and the theme
// choice the public footers use (AIV-P1-355).
export { PageHeader } from './components/PageHeader.tsx';
export { ThemeSwitch } from './components/ThemeSwitch.tsx';
export type { ThemeSwitchProps } from './components/ThemeSwitch.tsx';
export { useThemeChoice } from './hooks/useThemeChoice.ts';
export type { ThemeChoice } from './domain/shell.ts';
