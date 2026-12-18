// The job description file Add a job reads (AIV-P1-670). Pure: no React, no I/O.

/** The largest file taken: the files module's `job_description` limit (5 MB). */
export const MAX_JOB_FILE_BYTES = 5 * 1024 * 1024;

/** What reading a dropped file answers: its text, or one fixed reason, never anything of the file. */
export type ReadFileResult =
  { status: 'read'; text: string } | { status: 'noText' | 'unreadable' | 'tooLong' | 'tooLarge' | 'unsupported' };

/** The content type the files module stores each kind under. */
export const CONTENT_TYPE_OF = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;
