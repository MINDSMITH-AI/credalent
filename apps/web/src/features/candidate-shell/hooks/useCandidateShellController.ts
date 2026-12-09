import { usePathname } from 'next/navigation';
import { useAccountMenuController } from './useAccountMenuController.ts';

export function useCandidateShellController() {
  return { pathname: usePathname(), accountMenu: useAccountMenuController() };
}
