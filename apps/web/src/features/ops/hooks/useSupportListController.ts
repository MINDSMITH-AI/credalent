import type { QueueFilter } from '@credalent/support';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { supportHref, type TakeNotice } from '../domain/support.ts';
import { takeRequest } from '../services/support.ts';

/** "Take it", from the list and the request page. */
export function useTakeController() {
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<TakeNotice>(null);
  const onTake = (requestId: string) =>
    start(async () => {
      setNotice(null);
      try {
        const result = await takeRequest(requestId);
        if (result.error) setNotice({ error: result.error });
        else if (result.takenBy !== undefined) setNotice({ takenBy: result.takenBy });
      } catch {
        setNotice({ error: 'failed' });
      }
    });
  return { taking: pending, notice, onTake };
}

export function useSupportListController(base?: string) {
  const router = useRouter();
  return {
    ...useTakeController(),
    onFilterChange: (filter: string) => router.replace(supportHref(filter as QueueFilter, 1, base) as Route),
  };
}
