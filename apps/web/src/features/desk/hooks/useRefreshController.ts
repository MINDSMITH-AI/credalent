import { useRouter } from 'next/navigation';

/** "Try again" on a card whose read failed: the desk's server reads run again, nothing else changes. */
export function useRefreshController() {
  const router = useRouter();
  return () => router.refresh();
}
