import { useState } from 'react';
import { parseTab, shownTabs, splitTabs, TABS, type Scope, type Tab } from '../domain/filters.ts';
import type { InterviewsData, InterviewView } from '../domain/interviews.ts';

/** The global page's tabs (AIV-P1-713): which is open (`tab`, else `defaultTab`) and how to change it. */
type GlobalTabs = { scope: Scope; tab: Tab | null; defaultTab: Tab; onTab: (tab: Tab) => void };

/**
 * The Interviews list: which tab is open, its rows and each tab's count. Both lists arrive whole from the server.
 * With `global`, the tabs are Today, Upcoming, To schedule, Scorecards due, Completed and Cancelled (AIV-P1-713).
 */
// With nothing ongoing, the list opens on Completed so a held round is never hidden behind an empty tab (AIV-P1-321).
// shortcut: the job tab's view lives in state, not the URL; move it to the URL if people ask to link the Completed tab.
export function useInterviewsController(
  { ongoing, completed, cancelled, people, jobs }: Pick<InterviewsData, InterviewView | 'people' | 'jobs'>,
  global?: GlobalTabs,
) {
  const [view, setView] = useState<InterviewView>(
    ongoing.length === 0 && completed.length > 0 ? 'completed' : 'ongoing',
  );
  const counts: Record<string, number> = {
    ongoing: ongoing.length,
    completed: completed.length,
    cancelled: cancelled.length,
  };
  if (!global) {
    return {
      status: 'ready' as const,
      view: view as string,
      onViewChange: setView as (value: string) => void,
      rows: { ongoing, completed, cancelled }[view],
      counts,
      people,
      jobs,
    };
  }
  const by = splitTabs({ ongoing, completed, cancelled }, global.scope);
  const open = global.tab ?? global.defaultTab;
  return {
    status: 'ready' as const,
    view: open as string,
    onViewChange: (value: string) => global.onTab(parseTab(value, global.scope) ?? global.defaultTab),
    rows: by[open],
    counts: { ...counts, ...Object.fromEntries(TABS.map((tab) => [tab, by[tab].length])) },
    tabs: shownTabs(by, global.scope) as readonly string[],
    people,
    jobs,
  };
}
