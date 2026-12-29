import { z } from 'zod';

// A workspace admin's correction requests (AIV-P5-061).

export const correctionDoneInput = z.strictObject({ requestId: z.uuid(), note: z.string().trim().min(1).max(500) });

/** One request sent to this workspace, as the page draws it. */
export type CorrectionRow = {
  requestId: string;
  /** Each record the candidate has in this workspace. */
  records: { candidateId: string; name: string | null }[];
  description: string;
  requestedAt: Date;
  dueAt: Date;
  overdue: boolean;
};

export type CorrectionView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  note: string;
  onNoteChange: (note: string) => void;
  /** Someone else marked it done, or it was deleted, since the page was read. */
  gone: boolean;
  /** `false` keeps the card open on that. */
  onConfirm: () => Promise<void | false>;
};
