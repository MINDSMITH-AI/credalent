import { parseTab, shownTabs, splitTabs, TABS, type Scope, type Tab } from '../domain/filters.ts';
import type { InterviewsData } from '../domain/interviews.ts';

/** The open tab (`tab`, else `defaultTab`) of the list's `scope`, and how to change it. */
type Tabs = { scope: Scope; tab: Tab | null; defaultTab: Tab; onTab: (tab: Tab) => void };

/**
 * The Interviews list's tabs, rows and counts (AIV-P1-713): the global page's Today, Upcoming, To schedule, Scorecards
 * due, Completed and Cancelled, or a job's own without Today. The three lists arrive whole from the server.
 */
export function useInterviewsController(
  {
    ongoing,
    completed,
    cancelled,
    people,
    jobs,
  }: Pick<InterviewsData, 'ongoing' | 'completed' | 'cancelled' | 'people' | 'jobs'>,
  tabs: Tabs,
) {
  const by = splitTabs({ ongoing, completed, cancelled }, tabs.scope);
  const open = tabs.tab ?? tabs.defaultTab;
  return {
    status: 'ready' as const,
    view: open as string,
    onViewChange: (value: string) => tabs.onTab(parseTab(value, tabs.scope) ?? tabs.defaultTab),
    rows: by[open],
    counts: {
      ongoing: ongoing.length,
      completed: completed.length,
      cancelled: cancelled.length,
      ...Object.fromEntries(TABS.map((tab) => [tab, by[tab].length])),
    } as Record<string, number>,
    tabs: shownTabs(by, tabs.scope) as readonly string[],
    people,
    jobs,
  };
}
