import { useCallback, useEffect, useRef, useState } from 'react';
import { pageCount, type AllPeoplePage, type AllPeopleView, type PeopleOnly } from '../domain/allPeople.ts';
import * as actions from '../services/searchPeople.ts';

/** Debounce: a search runs once typing pauses. */
const SEARCH_DELAY_MS = 250;
const EMPTY: AllPeoplePage = { total: 0, rows: [] };

/**
 * "All people" (AIV-P2-139): one page of everyone, loaded as the view opens and searched as typing pauses. The text goes
 * to the server action's body and nowhere else: not the URL, storage or a log. A reply to an older request is dropped.
 */
export function useAllPeopleController(
  services: Pick<typeof actions, 'searchPeople'> = actions,
): AllPeopleView & { reload: () => void } {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [archived, setArchived] = useState(false);
  const [only, setOnly] = useState<PeopleOnly>('all');
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [state, setState] = useState<Pick<AllPeopleView, 'status' | 'data' | 'searched'>>({
    status: 'loading',
    data: EMPTY,
    searched: '',
  });
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Reads one page and shows it; the caller has already shown "loading" (the first read starts that way).
  const settle = useCallback(
    async (text: string, at: number, inArchive = false, narrow: PeopleOnly = 'all') => {
      const request = ++latest.current;
      const found = await services
        .searchPeople({ query: text.trim(), page: at, archived: inArchive, only: narrow })
        .catch(() => null);
      if (request !== latest.current) return;
      setState((s) => (found ? { status: 'ready', data: found, searched: text.trim() } : { ...s, status: 'error' }));
    },
    [services],
  );
  // A new list: the selection goes, so Archive or Restore never acts on someone no longer shown (AGENTS.md 1.5).
  const load = (text: string, at: number, inArchive = archived, narrow = only) => {
    setState((s) => ({ ...s, status: 'loading' }));
    setSelectedIds([]);
    return settle(text, at, inArchive, narrow);
  };

  useEffect(() => {
    void settle('', 0);
    return () => {
      latest.current += 1;
      clearTimeout(timer.current);
    };
  }, [settle]);

  return {
    ...state,
    archived,
    onArchivedChange(next) {
      clearTimeout(timer.current);
      setArchived(next);
      setPage(0);
      void load(query, 0, next);
    },
    only,
    onOnlyChange(next) {
      clearTimeout(timer.current);
      setOnly(next);
      setPage(0);
      void load(query, 0, archived, next);
    },
    selectedIds,
    onSelectedIdsChange: setSelectedIds,
    reload: () => void load(query, page),
    query,
    page,
    pages: pageCount(state.data.total),
    onQueryChange(next) {
      setQuery(next);
      setPage(0);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void load(next, 0), SEARCH_DELAY_MS);
    },
    onPage(next) {
      clearTimeout(timer.current);
      setPage(next);
      void load(query, next);
    },
    onRetry() {
      clearTimeout(timer.current);
      void load(query, page);
    },
  };
}
