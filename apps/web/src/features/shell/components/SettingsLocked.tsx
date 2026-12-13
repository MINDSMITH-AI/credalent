import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';

/**
 * Settings for an admin whose session has no second factor (AIV-P1-480): says why, in the app, instead of throwing them
 * out to the sign-in page. No artboard draws it; it follows the app's page header and plain-text pattern.
 */
export function SettingsLocked({ signInHref }: { signInHref: string }) {
  const t = useTranslations('shell.settingsLock');
  return (
    <section className="flex max-w-xl flex-col gap-3">
      <h1 className="font-display text-title tracking-tight text-text">{t('title')}</h1>
      <p className="text-body text-text-2">{t('body')}</p>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Link href={signInHref as Route} className={buttonClassName('primary')}>
          {t('signIn')}
        </Link>
        <Link href="/app" className={buttonClassName('secondary')}>
          {t('stay')}
        </Link>
      </div>
    </section>
  );
}
