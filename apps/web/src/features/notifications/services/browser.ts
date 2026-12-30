// Browser I/O for the bell's number. It is read from a route handler, not a server action: the proxy does not re-issue
// the session for /api, so a tab left open never counts as activity against "Sign out after inactivity" (AIV-P1-398),
// and a poll never waits in the queue of server actions.
import { z } from 'zod';

const answer = z.object({ waiting: z.number().int().min(0), workspace: z.string() });
export type Waiting = z.infer<typeof answer>;
const CHANGED = 'credalent:notifications';

/** The number and the workspace it is of; `null` when this read failed, `'stop'` when the session or membership is gone. */
export async function fetchWaiting(): Promise<Waiting | null | 'stop'> {
  try {
    const response = await fetch('/api/notifications', { cache: 'no-store' });
    if (response.status === 401 || response.status === 403) return 'stop';
    return response.ok ? answer.parse(await response.json()) : null;
  } catch {
    return null;
  }
}

/** The page changed something: the bell reads its number again. */
export const announceChange = () => window.dispatchEvent(new Event(CHANGED));
export function onChange(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}
