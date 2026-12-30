import { contentTypeFor, UPLOAD_LIMITS } from '@credalent/files';
import type { Source } from './application.ts';

// CVs that arrive with nobody at the screen (AIV-P2-167): by email, the inbound API or a linked Outlook folder.

export const CHANNELS = ['email', 'api', 'outlook'] as const;
export type Channel = (typeof CHANNELS)[number];

/** The application source a channel's arrivals are filed with; forwarded mail is `email` too. */
export const CHANNEL_SOURCE = { email: 'email', api: 'api', outlook: 'outlook' } as const satisfies Record<
  Channel,
  Source
>;

/** The standing confirmation's message key: a new wording is a new key, this one is never edited. */
export const CHANNEL_WORDING_KEY = 'channels.rightToProcess.v1';

/** Automatic arrivals a job takes per day in the workspace's time zone, over all channels (owner, 23 Dec 2026). */
export const CHANNEL_DAILY_CAP = 100;

/** `waiting` for its scan, `filed` as an application, on the job's Needs review list (`review`), or `dismissed`. */
export const ARRIVAL_STATUSES = ['waiting', 'filed', 'review', 'dismissed'] as const;
export type ArrivalStatus = (typeof ARRIVAL_STATUSES)[number];

/** Why an arrival waits under Needs review. */
export const REVIEW_REASONS = [
  'file_type',
  'file_too_large',
  'file_empty',
  'file_rejected',
  'daily_limit',
  'not_filed',
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

/** A CV still `waiting` for its scan after this long is listed too, so nothing accepted is out of sight. */
export const SCAN_OVERDUE_MS = 10 * 60_000;

/** How many waiting CVs one "Add" takes. */
export const MAX_ADD_WAITING = 1000;

/** The review reasons whose file is stored, so a person can add it (preview, then confirm). */
export const ADDABLE_REASONS: readonly ReviewReason[] = ['daily_limit', 'not_filed'];

export type FileProblem = Extract<ReviewReason, 'file_type' | 'file_too_large' | 'file_empty'>;

/** How a file of each CV type starts, as the CV parser reads it (evidence `looksLike`). */
const STARTS = {
  pdf: '%PDF-',
  docx: 'PK\x03\x04',
  jpg: '\xff\xd8\xff',
  jpeg: '\xff\xd8\xff',
  png: '\x89PNG',
} as const satisfies Record<(typeof UPLOAD_LIMITS.cv.extensions)[number], string>;
const isCvExtension = (extension: string): extension is keyof typeof STARTS => Object.hasOwn(STARTS, extension);

/**
 * The content type of a file that can be read as a CV, or why it cannot. By its name, never the sender's declared type,
 * and by its first bytes, as the files module's settling does not look inside. The limits are the CV upload's, but a
 * mailbox takes no photo: an email's pictures are mostly signature logos, and each would become an applicant.
 */
export function classifyAttachment(
  fileName: string,
  data: Uint8Array,
  channel: Channel,
): { contentType: string } | FileProblem {
  const size = data.length;
  const contentType = contentTypeFor(fileName);
  const extension = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  if (!contentType || !isCvExtension(extension)) return 'file_type';
  if (channel !== 'api' && contentType.startsWith('image/')) return 'file_type';
  if (size === 0) return 'file_empty';
  if (size > UPLOAD_LIMITS.cv.maxBytes) return 'file_too_large';
  if (!Buffer.from(data.subarray(0, 5)).toString('latin1').startsWith(STARTS[extension])) return 'file_type';
  return { contentType };
}

/** An erased person's arrival keeps this for its hash (ADR-034); no file's hash is empty. */
export const ERASED_SHA256 = '';
