import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { guardLeaving } from '../services/leaveGuard.ts';

/**
 * "Leave without saving?" for a form (DESIGN.md Forms): while `dirty`, a reload or closed tab gets the browser's prompt
 * and a click on a link to another page asks first; `leaveTo` (Cancel, Back) asks the same. A form with no changes
 * leaves silently.
 */
export function useLeaveGuard(dirty: boolean) {
  const router = useRouter();
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => (dirty ? guardLeaving(setAsking) : undefined), [dirty]);
  const go = (to: string) => router.push(to as Route);
  return {
    asking: asking !== null,
    leaveTo: (to: string) => (dirty ? setAsking(to) : go(to)),
    onKeepEditing: () => setAsking(null),
    onDiscard: () => {
      if (asking) go(asking);
      setAsking(null);
    },
  };
}
