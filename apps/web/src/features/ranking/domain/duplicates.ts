import { MERGE_REASON_MAX, type LikelyReason } from '@credalent/candidates';
import type { Source, Stage } from '@credalent/intake';
import { z } from 'zod';

/** The longest merge or undo reason, re-exported so components need not import the candidates module. */
export { MERGE_REASON_MAX };

/**
 * One side of a merge as the preview lists it: the record's name, every email and phone, the files its applications
 * arrived with (named by the files module, null when no name was kept; opened by id, never by a URL holding them), its
 * applications by job title with their stage and sources, and its evidence count. `keepsStage` is set on the merged side
 * for a job both applied to: the survivor's stage.
 */
export type MergeSide = {
  name: string;
  emails: string[];
  phones: string[];
  files: { fileId: string; name: string | null; receivedAt: Date }[];
  applications: { job: string; stage: Stage; sources: Source[]; keepsStage: Stage | null }[];
  evidenceSources: number;
  /** Their score on this job (AIV-P1-782); null when not assessed for it. */
  score: { backed: number; upTo: number } | null;
};

/** An earlier record this one may duplicate (AIV-P1-474), with every reason, contact first, and what merging combines. */
export type PossibleDuplicate = {
  personId: string;
  name: string;
  reasons: LikelyReason[];
  /** The title of another job the earlier record applied to (AIV-P1-284); null when none the member can see. */
  from: string | null;
  survivor: MergeSide;
  merged: MergeSide;
};

/**
 * A possible duplicate a recruiter in a group may not merge (ADR-029 point 11): one of the two records is also on a
 * job they do not see. No preview, and no job named: "Ask an admin to do this."
 */
export type AdminDuplicate = Pick<PossibleDuplicate, 'personId' | 'name' | 'reasons'> & { askAdmin: true };

/**
 * A row's duplicates (AIV-P1-018), sent only to admins and recruiters: how many records were merged into this one,
 * the newest merge an admin may still undo, and every earlier record this one may duplicate, those sharing an email or
 * phone first (AIV-P1-474).
 */
export type RowDuplicates = {
  personId: string;
  mergedCount: number;
  /** Set for admins only, while the newest merge is inside the workspace's undo window. */
  undo: { mergeId: string; name: string } | null;
  possible: (PossibleDuplicate | AdminDuplicate)[];
};

/** The reasons as one message key, in their order: `email_phone_name` (AIV-P1-475). */
export const basisKey = (reasons: readonly LikelyReason[]) => reasons.map((r) => r.replace('same_', '')).join('_');

/** The flag's short basis: the shared contact details, or the name when nothing else is shared. */
export const flagBasisKey = (reasons: readonly LikelyReason[]) =>
  basisKey(reasons.filter((r) => r !== 'same_name')) || 'name';

/**
 * What the preview marks "Different" (AIV-P1-475): the names when they do not match, and the emails or phones when both
 * records hold some and share none. A record holding none says so instead.
 */
export function differences({ reasons, survivor, merged }: Pick<PossibleDuplicate, 'reasons' | 'survivor' | 'merged'>) {
  const differ = (shared: LikelyReason, a: string[], b: string[]) =>
    !reasons.includes(shared) && a.length > 0 && b.length > 0;
  return {
    name: !reasons.includes('same_name'),
    emails: differ('same_email', survivor.emails, merged.emails),
    phones: differ('same_phone', survivor.phones, merged.phones),
  };
}

const reason = z.string().trim().min(1).max(MERGE_REASON_MAX);

/** A recruiter's confirmed merge; the server action validates it with the same schema. */
/** `jobId` is the ranking's job: a merge from a closed job's ranking is refused (AIV-P1-478). */
export const mergeSchema = z.object({ jobId: z.uuid(), survivorId: z.uuid(), mergedId: z.uuid(), reason });
/** An admin's confirmed undo. */
export const undoMergeSchema = z.object({ mergeId: z.uuid(), reason });

export type MergeResult = { ok: true } | { ok: false; error: 'invalid' | 'refused' | 'askAdmin' | 'failed' };

/**
 * Which dialog is open: the merge of a row into one of its possible duplicates (`survivorId`, the earlier record), or
 * the undo of its newest merge.
 */
export type DuplicateDialog = { rowId: string; kind: 'merge' | 'undo'; survivorId: string | undefined } | null;

type Kind = 'merge' | 'undo';

/** What the rows' duplicate actions show and do; the controller hook builds it and the components only render it. */
export type DuplicatesView = {
  /** `survivorId` names which possible duplicate's merge, for `merge`. */
  isOpen: (rowId: string, kind: Kind, survivorId?: string) => boolean;
  onOpenChange: (rowId: string, kind: Kind, open: boolean, survivorId?: string) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: (duplicates: RowDuplicates, kind: Kind) => boolean;
  /** The last confirmed change, for the success message. */
  done: 'merged' | 'undone' | null;
  /** The last confirm was refused as an admin's to do: the card says "Ask an admin to do this." */
  askAdmin: boolean;
  /** Rejects when nothing was saved, so the card shows "Nothing was changed". */
  onConfirm: (duplicates: RowDuplicates, kind: Kind) => Promise<void>;
};
