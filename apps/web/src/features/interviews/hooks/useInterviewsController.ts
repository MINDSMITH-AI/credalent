import { useState } from 'react';
import type { InterviewsData, InterviewView, JobTab } from '../domain/interviews.ts';

/** The Interviews list: which tab is open, its rows and each tab's count. Both lists arrive whole from the server. */
// With nothing ongoing, the list opens on Completed so a held round is never hidden behind an empty tab (AIV-P1-321).
// shortcut: the tab lives in state, not the URL; move it to the URL if people ask to link the Completed tab.
export function useInterviewsController(
  { ongoing, completed, cancelled, people, jobs }: InterviewsData,
  tab: JobTab | null = null,
) {
  // `?tab=` picks the tab it names: Completed for "completed", the open list for the others (which are slices of it).
  const [view, setView] = useState<InterviewView>(
    tab
      ? tab === 'completed'
        ? 'completed'
        : 'ongoing'
      : ongoing.length === 0 && completed.length > 0
        ? 'completed'
        : 'ongoing',
  );
  return {
    status: 'ready' as const,
    view,
    onViewChange: setView,
    rows: { ongoing, completed, cancelled }[view],
    counts: { ongoing: ongoing.length, completed: completed.length, cancelled: cancelled.length },
    people,
    jobs,
  };
}
