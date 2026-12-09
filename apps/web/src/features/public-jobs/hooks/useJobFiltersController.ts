import { useRouter } from 'next/navigation';
import { useOptimistic, useTransition } from 'react';
import { jobsHref, type City, type Family } from '../domain/jobs-list.ts';

type Chosen = { family: Family | 'all'; city: City | 'all' };

/**
 * The options change the URL (replace, so each arrow press adds no history) and the server renders the filtered list.
 * The chosen option shows as checked at once, and the list is marked busy, until that render arrives.
 */
export function useJobFiltersController(q: string, chosen: Chosen) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, show] = useOptimistic(chosen);
  return {
    family: shown.family,
    city: shown.city,
    pending,
    onFilterChange: (key: keyof Chosen, value: string) =>
      startTransition(() => {
        const next = { ...shown, [key]: value } as Chosen;
        show(next);
        router.replace(jobsHref({ q, ...next }), { scroll: false });
      }),
  };
}
