import { usePathname } from 'next/navigation';
import { secondFactorHref } from '@/features/sign-in/domain/signIn.ts';

/** The settings page that asks for a second factor (AIV-P1-480): where "Sign in with a second factor" goes. */
export function useSettingsLockController() {
  return { signInHref: secondFactorHref(usePathname()) };
}
