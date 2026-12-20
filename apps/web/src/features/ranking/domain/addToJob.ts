import { MAX_ADD_EXISTING, type PreviewAddExistingResult } from '@credalent/intake';
import { z } from 'zod';

// "Add to job" for people the team uploaded (AIV-P2-156).

/** The preview's input, validated on the server (AGENTS.md 3.7). Never the workspace: that is the session's. */
export const previewAddToJobSchema = z.strictObject({
  jobId: z.uuid(),
  personIds: z.array(z.uuid()).min(1).max(MAX_ADD_EXISTING),
});
export type PreviewAddToJobInput = z.infer<typeof previewAddToJobSchema>;

export const addToJobSchema = previewAddToJobSchema.extend({
  /** The recruiter's tick, under `import.rightToProcess.v1` with the job title. */
  rightToProcessConfirmed: z.literal(true),
  /** Made with the preview: confirming it twice adds once. */
  batchId: z.uuid(),
});
export type AddToJobInput = z.infer<typeof addToJobSchema>;

export type AddToJobError = 'invalid' | 'confirmationRequired' | 'jobNotFound' | 'alreadyAdded' | 'failed';
export type PreviewAddToJobResult = ({ ok: true } & PreviewAddExistingResult) | { ok: false; error: AddToJobError };
/** `notAdded` counts those refused at confirm time: changed since the preview, or applied themselves. */
export type AddToJobResult = { ok: true; added: number; notAdded: number } | { ok: false; error: AddToJobError };
