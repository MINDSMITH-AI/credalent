import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { resultHrefs, type EvidenceResult, type SearchResults, type SearchView } from '../domain/search.ts';
import * as actions from '../services/searchWorkspace.ts';

const NONE: Omit<SearchResults, 'evidence'> = { jobs: [], candidates: [] };
/** Debounce: a search runs once typing pauses (AIV-P1-049). */
const SEARCH_DELAY_MS = 200;

/** Whether a "/" or Cmd/Ctrl+K keypress came from somewhere a person types, where it must stay a slash. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * The top-bar search palette (AIV-P1-049): opened from the top bar, "/" or Cmd/Ctrl+K, searched as typing pauses; Enter opens the
 * first result and Tab reaches each result's link. A reply to an older query is dropped. Evidence by meaning
 * (AIV-P1-162) is its own request, so Jobs and Candidates show without waiting on the model.
 */
export function useSearchController(
  services: Pick<typeof actions, 'searchWorkspace' | 'searchEvidence'> = actions,
): SearchView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<SearchView['status']>('idle');
  const [names, setNames] = useState(NONE);
  const [evidenceStatus, setEvidenceStatus] = useState<SearchView['evidenceStatus']>('idle');
  const [evidence, setEvidence] = useState<EvidenceResult[]>([]);
  const latest = useRef(0);
  const results: SearchResults = { ...names, evidence };

  const reset = () => {
    setStatus('idle');
    setNames(NONE);
    setEvidenceStatus('idle');
    setEvidence([]);
  };

  // shortcut: "/" is a one-key shortcut with no way yet to turn it off (WCAG 2.1.4); add a member
  // setting to turn it off when speech-input users report it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || typing(event.target)) return;
      const slash = event.key === '/' && !event.metaKey && !event.ctrlKey;
      // `code` too: on an Arabic layout the K key reports another letter.
      const chord =
        (event.key.toLowerCase() === 'k' || event.code === 'KeyK') &&
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey;
      if (!slash && !chord) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return {
    open,
    onOpenChange(next) {
      setOpen(next);
      if (!next) {
        latest.current += 1;
        setQuery('');
        reset();
      }
    },
    query,
    onQueryChange(next) {
      setQuery(next);
      const request = ++latest.current;
      if (!next.trim()) return reset();
      setStatus('searching');
      setEvidenceStatus('searching');
      setTimeout(async () => {
        if (request !== latest.current) return;
        void services
          .searchEvidence({ query: next })
          .catch(() => null)
          .then((found) => {
            if (request !== latest.current) return;
            setEvidence(found?.evidence ?? []);
            setEvidenceStatus(found && !found.unavailable ? 'done' : 'unavailable');
          });
        const found = await services.searchWorkspace({ query: next }).catch(() => null);
        if (request !== latest.current) return;
        setNames(found ?? NONE);
        setStatus(found ? 'done' : 'error');
      }, SEARCH_DELAY_MS);
    },
    status,
    evidenceStatus,
    results,
    onKeyDown(event) {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const [first] = resultHrefs(results);
      if (!first) return;
      setOpen(false);
      // The hrefs are built from opaque ids, which typed routes cannot check.
      router.push(first as Route);
    },
    onChosen: () => setOpen(false),
  };
}
