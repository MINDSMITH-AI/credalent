// The job description file Add a job reads (AIV-P1-670). Pure: no React, no I/O.

import { UPLOAD_LIMITS } from '@credalent/files';

/** The largest file taken: the files module's `job_description` limit. */
export const MAX_JOB_FILE_BYTES = UPLOAD_LIMITS.job_description.maxBytes;

/** What reading a dropped file answers: its text, or one fixed reason, never anything of the file. */
export type ReadFileResult =
  { status: 'read'; text: string } | { status: 'noText' | 'unreadable' | 'tooLong' | 'tooLarge' | 'unsupported' };

/** The content type the files module stores each kind under. */
export const CONTENT_TYPE_OF = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;

/** PDF or Word by the file's first bytes (`%PDF-`, or the zip header of a .docx); null for anything else. Whether it reads is the reader's job. */
export function fileKind(bytes: Uint8Array): keyof typeof CONTENT_TYPE_OF | null {
  const at = (...signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
  if (at(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'pdf';
  return at(0x50, 0x4b, 0x03, 0x04) ? 'docx' : null;
}

const same = (text: string) => text.replace(/\r\n?/g, '\n').trim();

/** Whether the description still holds the text the file filled it with (as the browser's textarea keeps it); only then is the file saved. */
export const stillFromFile = (description: string, fileText: string) => same(description) === same(fileText);
