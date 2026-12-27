import { ARCHIVE_MAX, ARCHIVE_REASON_MAX, type ArchiveBlock } from '@credalent/candidates';
import { z } from 'zod';

// AIV-P2-140: archive and restore. Tidying, not a decision: the person leaves the working lists and nothing else
// changes. Every archive and restore goes through the preview and a person's Confirm (AGENTS.md 1.5).

export { ARCHIVE_MAX, ARCHIVE_REASON_MAX };
export type ArchiveMode = 'archive' | 'restore';

/**
 * AIV-P2-162 (owner, 20 Dec 2026): Archive is hidden for now; Restore stays on people already archived. UI only: the
 * data, server actions, checks and audit are unchanged, so turning this on brings Archive back.
 */
export const ARCHIVE_SHOWN: boolean = false;

const personIds = z.array(z.uuid()).min(1).max(ARCHIVE_MAX);
/** The preview's input: who to check. Opaque ids only. */
export const previewArchiveSchema = z.strictObject({ personIds });
/** Confirm's input. The reason is a person's free text about the candidates: in the body only, never logged. */
export const archiveSchema = z.strictObject({
  personIds,
  reason: z.string().trim().min(1).max(ARCHIVE_REASON_MAX),
});
export type ArchiveRequest = z.input<typeof archiveSchema>;

export type ArchiveTarget = { id: string; name: string | null };
export type Blocked = ArchiveTarget & { block: ArchiveBlock };
/** What one confirm did: who was archived or restored, and who the server refused, with why. */
export type ArchiveOutcome = { mode: ArchiveMode; done: number; blocked: Blocked[] };

/** The preview as it opened: who will be archived or restored, and who will not and why (archive only). */
export type ArchivePreview = { mode: ArchiveMode; people: ArchiveTarget[]; blocked: Blocked[] };

/** Splits the chosen people by the server's refusals, keeping the order they were chosen in. */
export function splitBlocked(
  people: readonly ArchiveTarget[],
  blocks: readonly { personId: string; block: ArchiveBlock }[],
): { people: ArchiveTarget[]; blocked: Blocked[] } {
  const byId = new Map(blocks.map((b) => [b.personId, b.block]));
  return {
    people: people.filter((p) => !byId.has(p.id)),
    blocked: people.flatMap((p) => {
      const block = byId.get(p.id);
      return block ? [{ ...p, block }] : [];
    }),
  };
}

/** The archive dialog and its opener, from `useArchiveController`. */
export type ArchiveView = {
  preview: ArchivePreview | null;
  /** Increases with each opening, so the card starts fresh. */
  opened: number;
  reason: string;
  onReasonChange: (reason: string) => void;
  /** Shown after Confirm with no reason: "Give a reason". */
  reasonMissing: boolean;
  /** The preview's check could not be read: nothing opened. */
  checkFailed: boolean;
  /** Someone chosen is an admin's to archive or restore: "Ask an admin to do this.", nothing changed. */
  askAdmin: boolean;
  done: ArchiveOutcome | null;
  onPreview: (mode: ArchiveMode, people: readonly ArchiveTarget[]) => Promise<void>;
  /** Resolves false, changing nothing, while the reason is empty. */
  onConfirm: () => Promise<boolean | undefined>;
  onCancel: () => void;
};
