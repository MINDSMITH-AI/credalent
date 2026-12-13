import { useEffect, useState } from 'react';
import { forgetSaved } from '../services/savedNotice.ts';

/** "Job saved" on the scoring guide the save moved to (AIV-P1-481): shown once, from `saved=1` in the address. */
export function useJobSavedNotice(saved: boolean): boolean {
  const [shown] = useState(saved);
  useEffect(() => {
    if (saved) forgetSaved();
  }, [saved]);
  return shown;
}
