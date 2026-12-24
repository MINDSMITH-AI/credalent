import 'server-only';
import type { FeatureKey } from '@credalent/billing';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, LockedState } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { featureState } from './features';
import { inActiveWorkspace } from './workspace';

/**
 * The page guard (AIV-P5-043): the shared locked state to render instead of the page, or null to go on. A route calls it
 * after the loader that authorises the page, so a refused member still gets the 403 page. Never an error page.
 */
export async function requireFeature(key: FeatureKey, back?: { href: Route; label: string }): Promise<ReactNode> {
  const state = (await inActiveWorkspace((ctx) => featureState(ctx, key)))?.value;
  if (!state?.lock) return null;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const reached = state.lock.error === 'quota_reached';
  const count =
    reached && key === 'core.jobs'
      ? t('featureLock.jobsCount', { used: state.used ?? 0, limit: Number(state.limit) })
      : null;
  return (
    <LockedState
      title={reached ? t('featureLock.limitTitle') : t('featureLock.title')}
      level={1}
      action={
        back && (
          <Link href={back.href} className={buttonClassName('secondary')}>
            {back.label}
          </Link>
        )
      }
    >
      {count ? `${count}. ` : ''}
      {t('featureLock.ask')}
    </LockedState>
  );
}
