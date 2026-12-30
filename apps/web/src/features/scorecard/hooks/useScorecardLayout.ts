import { useEffect, useRef, useState } from 'react';
import type { Layout, Tab } from '../domain/scorecard.ts';
import { useNarrow } from './useNarrow.ts';
import { focusNow } from '../services/focusNow.ts';

/**
 * Which tab and which competency the scorecard shows (AIV-P1-714): the tab, the current competency, "+ Add live task"
 * and where the focus goes when a note must be written (a refused submit, or "Edit" in the review). `refused` is the
 * note a refused submit asks for. Narrow screens (under 1100 px) have the extra "My questions" tab.
 */
export function useScorecardLayout({
  refused,
  liveTasks,
  start = 'guide',
}: {
  refused: string | null;
  liveTasks: number;
  /** The tab the page opens on. */
  start?: Tab;
}): Layout {
  const narrow = useNarrow();
  const [tab, setTab] = useState<Tab>(start);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [taskOpen, setTaskOpen] = useState(liveTasks > 0);
  const [seen, setSeen] = useState<string | null>(null);
  // A new object per ask, so choosing the same note again still moves the focus. A null `note` is the upload button.
  const [ask, setAsk] = useState<{ note: string | null } | null>(null);
  const handled = useRef(ask);
  const openNote = (competencyId: string) => {
    setCurrentId(competencyId);
    setTab(narrow ? 'questions' : 'guide');
    setAsk({ note: competencyId });
  };
  const openUpload = () => {
    setTab('notes');
    setAsk({ note: null });
  };
  // A refused submit names the note to fix: show its competency, then focus the note (derived during render).
  if (refused !== seen) {
    setSeen(refused);
    if (refused) openNote(refused);
  }
  useEffect(() => {
    if (!ask || handled.current === ask) return;
    if (ask.note === null ? tab !== 'notes' : tab !== 'guide' && tab !== 'questions') return;
    handled.current = ask;
    focusNow(
      ask.note === null
        ? // No upload while a summary is read or waits for a decision: the panel's title stands in.
          (document.querySelector<HTMLElement>('#meeting-upload button') ??
            document.getElementById('meeting-summary-title'))
        : document.getElementById(`note-${ask.note}`),
    );
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the tab and competency are triggers: the note exists once they show it
  }, [ask, tab, currentId]);
  return {
    narrow,
    tab,
    setTab,
    currentId,
    setCurrentId,
    taskOpen,
    openTask: () => setTaskOpen(true),
    openNote,
    openUpload,
  };
}
