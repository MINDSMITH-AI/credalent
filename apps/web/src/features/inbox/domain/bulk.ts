import { MAX_INBOX_MOVE } from '@credalent/intake';
import { z } from 'zod';
import type { InboxRow } from './inbox.ts';

// AIV-P1-023: acting on Inbox selections, always after a preview (AGENTS.md 1.5). There is never a reject action.

/** "Assess fully" moves to full assessment; "Save for later" to the pool. */
export const MOVES = ['assessing', 'in_pool'] as const;
export type Move = (typeof MOVES)[number];

export const MAX_MOVE = MAX_INBOX_MOVE;

export const moveSchema = z.strictObject({
  applicationIds: z.array(z.uuid()).min(1).max(MAX_MOVE),
  to: z.enum(MOVES),
});

export type MoveResult =
  | { ok: true; skipped: { applicationId: string; reason: 'withdrawn' | 'moved' }[] }
  | { ok: false; error: 'invalid' | 'refused' | 'failed' };

/**
 * The applications a move acts on (owner's decision, 1 Dec 2026): Assess fully only the best-fit one, so a person in
 * several jobs may stay in the Inbox under another; saved for later every new one, so they leave it.
 */
export const applicationsToMove = (rows: readonly InboxRow[], personIds: readonly string[], to: Move): string[] =>
  rows
    .filter((row) => personIds.includes(row.personId))
    .flatMap((row) => (to === 'assessing' ? [row.applicationId] : row.applicationIds));

/** What the confirmed move did, per person: "1 of 2 done. Paolo Garcia withdrew the application." */
export type Outcome = {
  to: Move;
  done: number;
  total: number;
  skipped: { name: string | null; reason: 'withdrawn' | 'moved' }[];
  /** The jobs the people moved to full assessment are on, each once (AIV-P1-782): the message links to their rankings. */
  jobs: { id: string; title: string }[];
};

/** What the bulk controller gives the Inbox. */
export type InboxBulkView = {
  selectedIds: readonly string[];
  onSelectedIdsChange: (ids: readonly string[]) => void;
  /** Whether a move of the current selection is over the limit (its button then says so). */
  tooMany: (to: Move) => boolean;
  onPreview: (to: Move, personIds: readonly string[]) => void;
  /** The open preview: the move and the people selected when it opened. */
  preview: { to: Move; people: { id: string; name: string | null; jobTitle: string }[] } | null;
  opened: number;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  done: Outcome | null;
  clearSelection: () => void;
  /** "Remove from job" (AIV-P1-465): opens its preview for the selected people's applications on the job shown. */
  onRemove?: (personIds: readonly string[]) => void;
};

export function outcomeOf(
  rows: readonly InboxRow[],
  personIds: readonly string[],
  to: Move,
  skipped: Extract<MoveResult, { ok: true }>['skipped'],
): Outcome {
  const people = rows.filter((row) => personIds.includes(row.personId));
  const notDone = people.flatMap((row) => {
    const hit = skipped.find((s) => row.applicationIds.includes(s.applicationId));
    return hit ? [{ name: row.name, reason: hit.reason }] : [];
  });
  const moved = people.filter((row) => !skipped.some((s) => row.applicationIds.includes(s.applicationId)));
  const jobs = to === 'assessing' ? [...new Map(moved.map((row) => [row.jobId, row.jobTitle]))] : [];
  return {
    to,
    done: moved.length,
    total: people.length,
    skipped: notDone,
    jobs: jobs.map(([id, title]) => ({ id, title })),
  };
}
