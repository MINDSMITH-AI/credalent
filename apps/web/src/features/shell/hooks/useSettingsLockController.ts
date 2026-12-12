import { usePathname } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { secondFactorHref } from '@/features/sign-in/domain/signIn.ts';

const onHash = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};

/** The settings page that asks for a second factor (AIV-P1-480): where "Sign in with a second factor" goes. */
export function useSettingsLockController() {
  // The members section is a fragment of /app/settings (its address redirects to it): the way back keeps it.
  const hash = useSyncExternalStore(
    onHash,
    () => window.location.hash,
    () => '',
  );
  return { signInHref: secondFactorHref(`${usePathname()}${hash}`) };
}
