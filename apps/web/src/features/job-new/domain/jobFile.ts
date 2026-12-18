// The job description file Add a job reads (AIV-P1-670). Pure: no React, no I/O.

/** The largest file taken: the files module's `job_description` limit (5 MB). */
export const MAX_JOB_FILE_BYTES = 5 * 1024 * 1024;

/** What reading a dropped file answers: its text, or one fixed reason, never anything of the file. */
export type ReadFileResult =
  { status: 'read'; text: string } | { status: 'noText' | 'unreadable' | 'tooLong' | 'tooLarge' | 'unsupported' };

/** The kind of a file from its first bytes, never from its name or the browser's type; null for anything else. */
export function kindOf(bytes: Uint8Array): { contentType: string; extension: 'pdf' | 'docx' } | null {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (head.includes('%PDF-')) return { contentType: 'application/pdf', extension: 'pdf' };
  if (head.startsWith('PK\x03\x04'))
    return {
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
    };
  return null;
}
