import { CHOICE_REASON_MAX, MAX_INBOX_MOVE, REMOVABLE, REMOVAL_REASONS, type RemovalReason } from '@credalent/intake';
import { z } from 'zod';

// AIV-P1-465: taking an application off its job, with a reason, after a preview; Undo and Restore return it.

export { REMOVAL_REASONS, type RemovalReason };
export const NOTE_MAX = CHOICE_REASON_MAX;

const applicationIds = z.array(z.uuid()).min(1).max(MAX_INBOX_MOVE);
/** Confirm's input. The note is the member's own text: in the body only, never logged (AGENTS.md 1.2). */
export const removeSchema = z.strictObject({
  applicationIds,
  reason: z.enum(REMOVAL_REASONS),
  note: z.string().max(NOTE_MAX).optional(),
});
export const restoreSchema = z.strictObject({ applicationIds });
/** The preview's read: whose open evidence request would close. Opaque ids only. */
export const openRequestsSchema = z
  .array(z.strictObject({ candidateId: z.uuid(), jobId: z.uuid() }))
  .max(MAX_INBOX_MOVE);

/** Whether Confirm may run: a reason picked, and "Other" with its text. */
export const reasonComplete = (reason: RemovalReason | null, note: string) =>
  reason !== null && (reason !== 'other' || note.trim().length > 0);

export type SkipReason = 'chosen' | 'pack' | 'moved';
export type Failure = { ok: false; error: 'invalid' | 'refused' | 'failed' };
export type RemoveResult =
  { ok: true; removed: string[]; skipped: { applicationId: string; reason: SkipReason }[] } | Failure;
export type RestoreResult = { ok: true; restored: string[] } | Failure;

/** One application a removal acts on, as its page shows it. */
export type RemovalTarget = {
  applicationId: string;
  candidateId: string;
  jobId: string;
  /** The job's title, which the copy names: "Remove 2 people from Senior AI Engineer?" */
  jobTitle: string;
  name: string | null;
};

/** The jobs a set of targets is on, as the copy names them: one title, or several joined. */
export const jobsOf = (targets: readonly RemovalTarget[]) => [...new Set(targets.map((t) => t.jobTitle))].join(', ');

/** What the controller gives a page: the open preview, its reason, and the last outcome with Undo. */
export type RemoveFromJobView = {
  preview: { targets: RemovalTarget[]; openRequests: number } | null;
  opened: number;
  onOpen: (targets: RemovalTarget[]) => void;
  reason: RemovalReason | null;
  note: string;
  onReasonChange: (reason: RemovalReason) => void;
  onNoteChange: (note: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  /** After a confirm: who was removed (Undo restores them) and who stayed, and why. After Undo or Restore: who is back. */
  done:
    | {
        kind: 'removed';
        removed: RemovalTarget[];
        skipped: { name: string | null; reason: SkipReason }[];
        total: number;
      }
    | { kind: 'restored'; restored: RemovalTarget[] }
    | null;
  onUndo: () => Promise<void>;
  onRestore: (target: RemovalTarget) => Promise<void>;
  /** A restore that did not go through: the page says so; nothing changed. */
  restoreFailed: boolean;
  pending: boolean;
};

/**
 * Whether a person may take this application off its job (AIV-P1-465): before anyone chose them for interview and
 * while in no decision pack. The server re-checks under its own lock; hiding the action is never the control.
 */
export const removable = (row: { stage: string; inPack?: true }) =>
  (REMOVABLE as readonly string[]).includes(row.stage) && !row.inPack;
