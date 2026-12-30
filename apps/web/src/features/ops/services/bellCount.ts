// Browser I/O for the operator bell's number (AIV-P2-230): a route handler, not a server action, as the recruiter bell's.
import { z } from 'zod';
import type { BellCount } from '../domain/bell.ts';

const answer = z.object({ waiting: z.int().min(0), approvals: z.int().min(0).nullable(), partial: z.boolean() });
const CHANGED = 'credalent:operator-bell';

/** Something that waited was handled on this page: the number is read again now, not at the next minute. */
export const bellChanged = () => window.dispatchEvent(new Event(CHANGED));
export function onBellChanged(read: () => void) {
  window.addEventListener(CHANGED, read);
  return () => window.removeEventListener(CHANGED, read);
}

/** The number, and whether a source could not be read; null when this read failed, `'stop'` when it was refused. */
export async function fetchBellCount(): Promise<BellCount | null | 'stop'> {
  try {
    const response = await fetch('/api/ops/bell', { cache: 'no-store' });
    if (response.status === 401 || response.status === 403) return 'stop';
    return response.ok ? answer.parse(await response.json()) : null;
  } catch {
    return null;
  }
}
