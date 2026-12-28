import { useRef, useState } from 'react';
import { classifyTerm, NO_RESULTS, type ConsoleSearchStatus, type ConsoleSearchView } from '../domain/consoleSearch.ts';
import { searchConsole } from '../services/searchConsole.ts';

/** A search runs once typing pauses, as the recruiter's does (AIV-P1-049). */
const DELAY_MS = 250;

/**
 * The console's top-bar search (AIV-P5-063). The term is held here only. An email address or a phone number never leaves
 * the browser. A reply to an older term is dropped.
 */
export function useConsoleSearchController(): ConsoleSearchView {
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState<ConsoleSearchStatus>('idle');
  const [results, setResults] = useState(NO_RESULTS);
  const [open, setOpen] = useState(false);
  const latest = useRef(0);
  return {
    term,
    status,
    results,
    open: open && status !== 'idle',
    onOpenChange: setOpen,
    onTermChange(next) {
      setTerm(next);
      setOpen(true);
      setResults(NO_RESULTS);
      const request = ++latest.current;
      const { kind } = classifyTerm(next);
      if (kind !== 'search') return setStatus(kind === 'refused' ? 'refused' : 'idle');
      setStatus('searching');
      setTimeout(async () => {
        if (request !== latest.current) return;
        const found = await searchConsole(next).catch(() => null);
        if (request !== latest.current) return;
        setResults(found ?? NO_RESULTS);
        setStatus(found ? 'done' : 'error');
      }, DELAY_MS);
    },
  };
}
