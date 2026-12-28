import type { ModelChangeRefusal, NewModelChange } from '@credalent/ops';
import { z } from 'zod';

// AIV-P5-073: what the model change log's forms send. Shape and size only; the use case checks what may be kept.
export const newModelChangeSchema = z.object({
  version: z.string().max(20),
  releasedOn: z.string().max(10),
  sentence: z.string().max(1000),
  templateVersions: z.array(z.string().max(200)).max(100),
});
export const correctionSchema = z.object({
  id: z.uuid(),
  sentence: z.string().max(1000),
  reason: z.string().max(500),
});

export const MODEL_PAGE_SIZE = 10;

export type ModelChangeResult = { refused: ModelChangeRefusal } | { refused?: undefined; change?: NewModelChange };

/** The form field a refusal is about, so its message sits under it. */
export const refusedField = (code: ModelChangeRefusal) =>
  code.startsWith('version_')
    ? 'version'
    : code.startsWith('date_')
      ? 'releasedOn'
      : code === 'prompt_unreleased'
        ? 'templateVersions'
        : 'sentence';

/** What the "Add a change" dialog shows and does. */
export type ModelChangeView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  values: NewModelChange;
  onChange: (patch: Partial<NewModelChange>) => void;
  /** The checked entry as it will appear, or null while the form is shown. */
  preview: NewModelChange | null;
  refused: ModelChangeRefusal | null;
  failed: boolean;
  previewing: boolean;
  onPreview: () => void;
  onEdit: () => void;
  onConfirm: () => Promise<boolean>;
};

/** What one entry's "Correct" card shows and does. */
export type ModelCorrectionView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sentence: string;
  onSentenceChange: (sentence: string) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  refused: ModelChangeRefusal | null;
  done: boolean;
  canCorrect: boolean;
  onConfirm: () => Promise<boolean>;
};
