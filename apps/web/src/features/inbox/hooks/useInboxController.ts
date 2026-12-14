import type { Source } from '@credalent/intake';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  PAGE_SIZE,
  parseView,
  rowsFromSource,
  rowsInView,
  sourcesIn,
  type InboxData,
  type View,
} from '../domain/inbox.ts';
import { replaceViewInUrl } from '../services/viewUrl.ts';

/** The Inbox: the view from the URL, its rows, and how many "Show more" has revealed (back to 25 on a new view). */
export function useInboxController(data: InboxData) {
  const initial = parseView(useSearchParams().get('view'));
  const [view, setView] = useState<View>(initial);
  const [shown, setShown] = useState(PAGE_SIZE);
  // shortcut: the source filter is local state, not in the URL; put it there when a recruiter needs to share a filtered Inbox.
  const [source, setSource] = useState<Source | null>(null);
  const rows = rowsFromSource(rowsInView(data, view), source);
  return {
    status: 'ready' as const,
    data,
    view,
    source,
    sources: sourcesIn(data),
    /** Everyone in the open view, for "Assess all"; `rows` is the page shown. */
    allRows: rows,
    rows: rows.slice(0, shown),
    total: rows.length,
    onViewChange(next: string) {
      const parsed = parseView(next);
      setView(parsed);
      setShown(PAGE_SIZE);
      replaceViewInUrl(parsed);
    },
    onSourceChange(next: string) {
      setSource(sourcesIn(data).find((s) => s === next) ?? null);
      setShown(PAGE_SIZE);
    },
    onShowMore: () => setShown((n) => n + PAGE_SIZE),
  };
}
