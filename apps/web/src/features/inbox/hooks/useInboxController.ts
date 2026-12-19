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

/** The Inbox: the view from the URL, its rows, and the page shown (back to the first on a new view). */
export function useInboxController(data: InboxData) {
  const initial = parseView(useSearchParams().get('view'));
  const [view, setView] = useState<View>(initial);
  const [pageAsked, setPage] = useState(0);
  // shortcut: the source filter is local state, not in the URL; put it there when a recruiter needs to share a filtered Inbox.
  const [source, setSource] = useState<Source | null>(null);
  const rows = rowsFromSource(rowsInView(data, view), source);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(pageAsked, pages - 1);
  return {
    status: 'ready' as const,
    data,
    view,
    source,
    sources: sourcesIn(data),
    /** Everyone in the open view, for "Assess all"; `rows` is the page shown. */
    allRows: rows,
    rows: rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    page,
    pages,
    from: page * PAGE_SIZE,
    onPageChange: setPage,
    total: rows.length,
    onViewChange(next: string) {
      const parsed = parseView(next);
      setView(parsed);
      setPage(0);
      replaceViewInUrl(parsed);
    },
    onSourceChange(next: string) {
      setSource(sourcesIn(data).find((s) => s === next) ?? null);
      setPage(0);
    },
  };
}
