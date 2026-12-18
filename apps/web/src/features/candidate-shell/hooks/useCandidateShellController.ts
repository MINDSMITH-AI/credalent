import { usePathname } from 'next/navigation';

export function useCandidateShellController() {
  return { pathname: usePathname() };
}
