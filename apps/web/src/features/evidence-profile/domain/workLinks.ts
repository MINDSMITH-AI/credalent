import type { WorkLinkRead } from '@credalent/evidence';

// AIV-P1-469: a link a member added by hand, as the profile lists it: "Linked by you on 12 Dec · Reading…", then the
// read's result. Pure: the read is matched to the link on the server.

/** Where the link's read stands; no read yet (its event still in the outbox) is reading too. */
export type AddedLinkState = 'reading' | 'read' | 'fork' | 'notRead';

export function addedLinkState(read: Pick<WorkLinkRead, 'status'> | undefined): AddedLinkState {
  if (!read || read.status === 'pending' || read.status === 'failed') return 'reading';
  if (read.status === 'read') return 'read';
  return read.status === 'fork' ? 'fork' : 'notRead';
}

/** One added link on the profile. `url` is null for a hiring owner or interviewer (AGENTS.md 1.9); `by` null once gone. */
export type AddedLink = {
  sourceId: string;
  url: string | null;
  by: string | null;
  mine: boolean;
  /** ISO. */
  at: string;
  state: AddedLinkState;
};
