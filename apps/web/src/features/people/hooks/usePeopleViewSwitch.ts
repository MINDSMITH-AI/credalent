import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import type { PeopleViewName } from '../domain/viewParam.ts';

/** Switches the Candidates view; the URL holds only which view is open, never a search (AGENTS.md 1.2). */
export function usePeopleViewSwitch() {
  const router = useRouter();
  return (view: PeopleViewName) =>
    router.replace((view === 'all' ? '/app/candidates?view=all' : '/app/candidates') as Route);
}
