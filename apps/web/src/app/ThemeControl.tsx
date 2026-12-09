import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { readTheme } from '@/features/shell/services/request.ts';
import { ThemeSwitchClient } from './ThemeSwitchClient.tsx';

/** The public footer's theme switch, from the request's cookie (a Server Component, so the labels are not shipped as a bundle). */
export async function ThemeControl() {
  const [t, initial] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), readTheme()]);
  return (
    <ThemeSwitchClient
      initial={initial}
      labels={{
        legend: t('theme.label'),
        system: t('theme.system'),
        light: t('theme.light'),
        dark: t('theme.dark'),
      }}
    />
  );
}
