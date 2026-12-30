// Browser I/O for what newly needs the candidate (AIV-P2-247): a route handler, not a server action, as the recruiter
// bell's, so a poll never waits in the queue of server actions.
import { z } from 'zod';

const answer = z.object({ waiting: z.number().int().min(0) });

/** The number; `null` when this read failed, `'stop'` when the session is gone or the site is closed. */
export async function fetchNeedsYou(): Promise<number | null | 'stop'> {
  try {
    const response = await fetch('/candidates/bell', { cache: 'no-store' });
    if (response.status === 401 || response.status === 404) return 'stop';
    return response.ok ? answer.parse(await response.json()).waiting : null;
  } catch {
    return null;
  }
}
