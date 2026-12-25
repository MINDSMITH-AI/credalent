import { useState } from 'react';

/**
 * When a row's field errors show (AIV-P1-482): once a save was tried, and for a row once its Done was refused; a row
 * added since the last save try shows none until it is left or saved.
 */
export function useRowChecks() {
  const [checked, setChecked] = useState(false);
  const [doneTried, setDoneTried] = useState<ReadonlySet<string>>(() => new Set());
  const [untouched, setUntouched] = useState<ReadonlySet<string>>(() => new Set());
  return {
    /** A save was tried. */
    checked,
    shows: (id: string) => doneTried.has(id) || (checked && !untouched.has(id)),
    touch: (...ids: string[]) => setDoneTried((tried) => new Set([...tried, ...ids])),
    added: (id: string) => setUntouched((ids) => new Set(ids).add(id)),
    saveTried() {
      setChecked(true);
      setUntouched(new Set());
    },
  };
}
