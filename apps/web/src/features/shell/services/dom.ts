import type { Theme, ThemeChoice } from '../domain/shell.ts';

/** Switches the page at once; the cookie (setTheme) makes it stick. "system" drops the attribute so the CSS follows the OS. */
export const applyTheme = (choice: ThemeChoice) => {
  if (choice === 'system') delete document.documentElement.dataset['theme'];
  else document.documentElement.dataset['theme'] = choice;
};

const dark = '(prefers-color-scheme: dark)';
export const systemTheme = (): Theme => (window.matchMedia(dark).matches ? 'dark' : 'light');
export const watchSystemTheme = (onChange: () => void) => {
  const query = window.matchMedia(dark);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
