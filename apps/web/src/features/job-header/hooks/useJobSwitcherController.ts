import { useEffect, useRef, useState } from 'react';
import { findJobs, switchHref, switchTarget, type JobSwitcherView, type SwitchJob } from '../domain/switcher.ts';
import { useCurrentJobPage } from './useCurrentJobPage.ts';

/**
 * The job switcher (AIV-P1-712): the open state, the search text (state only, never in the URL), the arrow-key position
 * and the destination. A pick closes the switcher and then clicks one hidden link, so a page with unsaved changes asks
 * "Leave without saving?" through the same link guard as the sidebar (`guardLeaving`).
 */
export function useJobSwitcherController(jobId: string, jobs: readonly SwitchJob[]): JobSwitcherView {
  const current = useCurrentJobPage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // A new object per pick, so picking the same job again still runs the effect.
  const [target, setTarget] = useState<{ href: string } | null>(null);
  const go = useRef<HTMLAnchorElement>(null);
  const shown = findJobs(jobs, query);
  const position = Math.min(active, Math.max(0, shown.length - 1));

  useEffect(() => {
    if (target) go.current?.click();
  }, [target]);

  const pick = (job: SwitchJob) => {
    setOpen(false);
    if (job.id !== jobId) setTarget({ href: switchHref(job.id, switchTarget(current, job)) });
  };
  return {
    open,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      // Every opening starts clean: a search belongs to one visit.
      setQuery('');
      setActive(0);
    },
    query,
    onQueryChange: (next: string) => {
      setQuery(next);
      setActive(0);
    },
    shown,
    active: position,
    onKeyDown: (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (shown.length) setActive((position + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const job = shown[position];
        if (job) pick(job);
      }
    },
    onPick: pick,
    go,
    goHref: target?.href ?? '#',
  };
}
