import { UPLOAD_LIMITS } from '@credalent/files';
import { z } from 'zod';

// The one call of the inbound API (AIV-P2-172): POST /api/v1/jobs/{jobId}/applications. The public page at
// /developers/api describes it; keep the two together.

export const MAX_FILE_BYTES = UPLOAD_LIMITS.cv.maxBytes;
/** The file plus its multipart envelope: refused before it is read whole. */
export const MAX_BODY_BYTES = MAX_FILE_BYTES + 64 * 1024;

export const inboundRequestSchema = z.strictObject({
  jobId: z.uuid(),
  /** Printable ASCII, the caller's own: the same key and file is the same request. */
  idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,200}$/),
});

export const fileNameSchema = z.string().min(1).max(255);

/** The status of each refusal, by its code; a code not listed is a fault (500). */
export const REFUSAL_STATUS: Partial<Record<string, number>> = {
  invalid_request: 422,
  job_not_found: 404,
  channel_off: 409,
  job_closed: 409,
  idempotency_conflict: 409,
  file_too_large: 413,
  file_type: 415,
  file_empty: 422,
  file_rejected: 422,
  daily_limit: 429,
  busy: 429,
};

/** Seconds a 429 asks the caller to wait before sending again. */
export const RETRY_AFTER: Partial<Record<string, number>> = { busy: 5, daily_limit: 3600 };
