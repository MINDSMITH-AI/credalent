import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { guardBack, guardLeaving } from '../services/leaveGuard.ts';

/** Where the person was going when asked: a page of the app, or back in the browser's history. */
type Leaving = { to: string } | 'back';

/**
 * "Leave without saving?" for a form (DESIGN.md Forms): while `dirty`, a reload or closed tab gets the browser's prompt,
 * and a click on a link to another page or the browser's Back asks first; `leaveTo` (Cancel, Back) asks the same. A form
 * with no changes leaves silently.
 */
export function useLeaveGuard(dirty: boolean) {
  const router = useRouter();
  const [asking, setAsking] = useState<Leaving | null>(null);
  const unsaved = useRef(dirty);
  const back = useRef<ReturnType<typeof guardBack> | null>(null);
  const stop = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    const guard = guardBack(
      () => unsaved.current,
      () => setAsking('back'),
    );
    back.current = guard;
    return guard.stop;
  }, []);
  useEffect(() => {
    unsaved.current = dirty;
    if (!dirty) return undefined;
    back.current?.arm();
    stop.current = guardLeaving((to) => setAsking({ to }));
    return stop.current;
  }, [dirty]);
  const go = (to: string) => router.push(to as Route);
  return {
    asking: asking !== null,
    leaveTo: (to: string) => (dirty ? setAsking({ to }) : go(to)),
    onKeepEditing: () => setAsking(null),
    onDiscard: () => {
      if (asking === 'back') {
        // Answered here: the browser does not ask a second time if Back leaves the app.
        stop.current?.();
        back.current?.leave();
      } else if (asking) go(asking.to);
      setAsking(null);
    },
  };
}
