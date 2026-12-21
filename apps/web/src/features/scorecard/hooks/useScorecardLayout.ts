import { useEffect, useRef, useState } from 'react';
import type { Layout, Tab } from '../domain/scorecard.ts';
import { useNarrow } from './useNarrow.ts';
import { focusNow } from '../services/focusNow.ts';

/**
 * Which tab and which competency the scorecard shows (AIV-P1-714): the tab, the current competency, "+ Add live task"
 * and where the focus goes when a note must be written (a refused submit, or "Edit" in the review). `refused` is the
 * note a refused submit asks for. Narrow screens (under 1100 px) have the extra "My questions" tab.
 */
export function useScorecardLayout({ refused, liveTasks }: { refused: string | null; liveTasks: number }): Layout {
  const narrow = useNarrow();
  const [tab, setTab] = useState<Tab>('guide');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [taskOpen, setTaskOpen] = useState(liveTasks > 0);
  const [seen, setSeen] = useState<string | null>(null);
  // A new object per ask, so choosing the same note again still moves the focus.
  const [ask, setAsk] = useState<{ id: string } | null>(null);
  const handled = useRef(ask);
  const openNote = (competencyId: string) => {
    setCurrentId(competencyId);
    setTab(narrow ? 'questions' : 'guide');
    setAsk({ id: competencyId });
  };
  // A refused submit names the note to fix: show its competency, then focus the note (derived during render).
  if (refused !== seen) {
    setSeen(refused);
    if (refused) openNote(refused);
  }
  useEffect(() => {
    if (!ask || handled.current === ask || (tab !== 'guide' && tab !== 'questions')) return;
    handled.current = ask;
    focusNow(document.getElementById(`note-${ask.id}`));
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the tab and competency are triggers: the note exists once they show it
  }, [ask, tab, currentId]);
  return { narrow, tab, setTab, currentId, setCurrentId, taskOpen, openTask: () => setTaskOpen(true), openNote };
}
