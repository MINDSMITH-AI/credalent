import type { Choices } from '@credalent/notifications';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import type { HowWeTellYouProps } from '../domain/choices.ts';
import { announceChange } from '../services/browser.ts';
import { saveNotificationChoices } from '../services/notificationActions.ts';

/** Saves each change as it is made, in order; the screen keeps what the member chose whether or not it was saved. */
export function useChoices(initial: Choices): HowWeTellYouProps {
  const router = useRouter();
  const [choices, setChoices] = useState(initial);
  const [failed, setFailed] = useState(false);
  const queue = useRef(Promise.resolve());

  const save = (next: Choices) => {
    setChoices(next);
    queue.current = queue.current.then(async () => {
      try {
        await saveNotificationChoices(next);
        setFailed(false);
        // A subject turned off in the app leaves the list and the bell's number.
        announceChange();
        router.refresh();
      } catch {
        setFailed(true);
      }
    });
  };
  return { choices, failed, onChange: save, onRetry: () => save(choices) };
}
