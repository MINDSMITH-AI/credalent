import { NAME_MAX } from '@credalent/candidates';
import { UPLOAD_LIMITS } from '@credalent/files';
import { practicalFactsSchema, type ApplySource } from '@credalent/intake';
import { SLUG } from '@credalent/jobs';
import { z } from 'zod';
import type { DirectUpload } from '@/features/files/domain/files.ts';
import type { DetailsErrors, FactsDraft } from './practicalDetails.ts';

// The candidate site's apply form (AIV-P3-008). Pure: no React, no I/O (ADR-003).

/** Messages are keys under `apply.errors` in packages/i18n. */
export type ApplyErrorKey = 'fullNameRequired' | 'linkInvalid' | 'consentRequired';
type ApplyField = 'fullName' | 'workLinks' | 'consent';

const LINK_MAX = 2048;
/** "Where you are based": a city and country, nothing longer. */
export const LOCATION_MAX = 120;

const isWebAddress = (value: string) => {
  const url = URL.parse(value);
  return url !== null && (url.protocol === 'https:' || url.protocol === 'http:');
};
// A blank field is no link; anything else must be an http(s) address.
const link = z
  .string()
  .trim()
  .max(LINK_MAX, 'linkInvalid')
  .refine((value) => value === '' || isWebAddress(value), 'linkInvalid');

/**
 * What the form sends, validated in the browser for the messages and again on the server (AGENTS.md 3.7). The job is
 * named by its public slug, never an id; the workspace and job come from the slug on the server. `applyKey` is the
 * form's random key. The application's email is
 * the account's verified one, read from the session (AIV-P3-016): `shownEmail` is only compared with it, so a form opened
 * as one account is never sent as another.
 */
export const applyInput = z.strictObject({
  slug: z.string().max(100).regex(SLUG),
  applyKey: z.uuid(),
  fullName: z.string().trim().min(1, 'fullNameRequired').max(NAME_MAX, 'fullNameRequired'),
  shownEmail: z.string().max(254),
  location: z.string().trim().max(LOCATION_MAX),
  cvFileId: z.uuid().nullable(),
  workLinks: z.array(link).max(2),
  consent: z.literal(true, 'consentRequired'),
  // The tagged link the form was opened from (AIV-P3-018); the server normalises it, so any string is safe to send.
  source: z.string().max(40).optional(),
  // "Practical details (optional)" (AIV-P2-163): stored as the candidate's own with the application; never scored.
  facts: practicalFactsSchema.optional(),
});
export type ApplyInput = z.infer<typeof applyInput>;

/** The links the candidate filled in. */
export const filledLinks = (links: readonly string[]): string[] => links.filter((l) => l !== '');

/** The first message of each field the input failed on, or null when it passes. */
export function applyErrors(input: unknown): Partial<Record<ApplyField, ApplyErrorKey>> | null {
  const parsed = applyInput.safeParse(input);
  if (parsed.success) return null;
  const found: Partial<Record<ApplyField, ApplyErrorKey>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (field === 'fullName' || field === 'workLinks' || field === 'consent')
      found[field] ??= issue.message as ApplyErrorKey;
  }
  return found;
}

/** The CV's own checks, before anything is uploaded (AIV-P1-376): the type first, then the size. The server checks again. */
export type CvFileError = 'wrongType' | 'tooBig';
const cvFileSchema = z.object({
  name: z
    .string()
    .refine(
      (name) => (UPLOAD_LIMITS.cv.extensions as readonly string[]).includes(name.split('.').pop()?.toLowerCase() ?? ''),
      'wrongType',
    ),
  size: z.number().max(UPLOAD_LIMITS.cv.maxBytes, 'tooBig'),
});
/** The message key a chosen CV fails on, or null when it can be uploaded. */
export const cvFileError = (file: Pick<File, 'name' | 'size'>): CvFileError | null =>
  (cvFileSchema.safeParse(file).error?.issues[0]?.message as CvFileError | undefined) ?? null;

/** "2.4 MB", "340 KB": a file's size as the candidate reads it (binary, like the limit's "10 MB" = 10 MiB). */
export const formatSize = (bytes: number): string =>
  bytes >= 2 ** 20 ? `${(bytes / 2 ** 20).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 2 ** 10))} KB`;

/** What `sendApplication` answers. `alreadyApplied` and `cvNotAccepted` have their own words; the rest are one retry. */
export type SendResult =
  | { ok: true }
  // AIV-P3-017: the job's close day passed before the form was sent.
  | { ok: false; error: 'closed'; closedOn: string }
  | {
      ok: false;
      error:
        | 'accountNeeded'
        | 'accountChanged'
        | 'invalid'
        | 'alreadyApplied'
        | 'cvNotAccepted'
        | 'gone'
        | 'limited'
        | 'failed';
    };

/** The account's own fields, prefilled, and the tagged link the form was opened from (AIV-P3-018). */
export type ApplyPrefill = { fullName: string; location: string; source?: ApplySource };

export type ApplyPhase = 'editing' | 'sending' | 'sent';

/** What the form shows and does: the controller hook returns it, the component only renders it. */
export type ApplyModel = {
  phase: ApplyPhase;
  values: { fullName: string; location: string; workLinks: [string, string]; consent: boolean };
  /** Each field's message after a refused send; empty before the first send. */
  errors: Partial<Record<ApplyField, ApplyErrorKey>>;
  /** "Practical details (optional)" as typed (AIV-P2-163), and each refused field's message key. */
  details: FactsDraft;
  detailsErrors: DetailsErrors;
  onDetails: (details: FactsDraft) => void;
  /** The server's refusal of the last send, or null. */
  failure:
    | Exclude<Extract<SendResult, { ok: false }>['error'], 'cvNotAccepted' | 'closed'>
    // AIV-P3-017: the job's close day passed; the day travels with the refusal, so the two cannot drift apart.
    | { closedOn: string }
    | null;
  /** `signedOut`: the session ended, so the chosen CV was not uploaded; it stays until a file is chosen again. */
  upload: DirectUpload | { phase: 'error'; message: 'signedOut' | CvFileError };
  /** The CV being uploaded or uploaded, shown with Remove; null when none (or when it was refused). */
  file: { name: string; size: number } | null;
  /** The picker's `accept`. */
  accept: string;
  onChange: (field: 'fullName' | 'location', value: string) => void;
  onLink: (index: 0 | 1, value: string) => void;
  onConsent: (checked: boolean) => void;
  onFile: (file: File) => void;
  onRemoveFile: () => void;
  onSend: () => void;
  /** Whether the application went with no work link, for the evidence-later line. */
  sentWithoutLinks: boolean;
};

/** A filled link that is not a web address. */
export const badLink = (value: string): boolean => value.trim() !== '' && !isWebAddress(value.trim());

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** "six" for 6, as the copy reads; the numeral past ten. */
export const countWord = (n: number): string => WORDS[n] ?? String(n);
